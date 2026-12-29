/* =========================================================
   ShareSheet — ONE share sheet for posts, reels, stories, profiles
   (Notifications / Share / Chat brief Part B §11). Built on AppSheet
   (half + full); no new sheet system.

   Layout (§11.1): handle + title, a small preview (true shape) with the
   author, search, a recipients grid (multi-select with a check badge),
   an optional one-line message once someone is selected, an action row
   (Add to story · Copy link · Share via… · QR · Save — only what the SERVER
   allows, GET /share/options), and a sticky "Send to N".

   Behaviour (§11.2): optimistic — the sheet closes and a toast says
   "Sent to 3"; a partial result lists what failed with a Retry that re-sends
   ONLY the failed recipients under the same idempotency key; more than 10
   recipients keeps the sheet open with a clear message; a double tap is one
   send (SendGuard + key); copy link works offline from cache when it can.
   Selection state is a check badge, not a pressed colour: there is no sticky
   press effect on touch.
   ========================================================= */
import React from 'react'
import { Share, StyleSheet, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { radius, space } from '@/shared/theme/tokens'
import { AppSheet, Avatar, Button, Icon, SearchField, Text, Touchable, toast, type IconName } from '@/shared/ui'
import { RemoteImage } from '@/shared/ui/RemoteImage'
import * as Clipboard from '@/shared/device/clipboard'
import { useChatInbox } from '@/features/messaging/hooks/ChatContext'
import { shareGateway } from '../services/shareApi'
import { shareActions, DEFAULT_SUBJECT, type ShareActions } from '../lib/shareOptions'
import {
  MAX_RECIPIENTS, SendGuard, buildRequest, newIdempotencyKey, retryRequest, summarize, validateSelection,
  type Recipient, type SendRequest,
} from '../lib/shareSend'
import type { ShareSuggestion, ShareTarget } from '../types'

export interface ShareSheetProps {
  visible: boolean
  onClose: () => void
  target: ShareTarget
  /** Opens the story editor with the item as a card sticker (the create-flow rules apply). */
  onAddToStory?: () => void
  onQr?: () => void
  onSave?: () => void
  /** Called once at least one recipient got it (so the caller can bump its share count). */
  onSent?: (sent: number) => void
  /** Entry-specific rows under the action row (a reel's Repost / Remix / Not interested / Report). */
  extras?: React.ReactNode
}

const keyOf = (r: Recipient) => `${r.type}:${r.id}`
const guard = new SendGuard<unknown>()

export function ShareSheet({ visible, onClose, target, onAddToStory, onQr, onSave, onSent, extras }: ShareSheetProps) {
  const { t } = useTranslation()
  const th = useTheme()
  const c = th.colors
  const { conversations } = useChatInbox()

  const [actions, setActions] = React.useState<ShareActions | null>(null)
  const [remote, setRemote] = React.useState<ShareSuggestion[] | null>(null)
  const [query, setQuery] = React.useState('')
  const [picked, setPicked] = React.useState<Map<string, ShareSuggestion>>(new Map())
  const [message, setMessage] = React.useState('')
  const [notice, setNotice] = React.useState<string | null>(null)
  const idemKey = React.useRef(newIdempotencyKey())

  // Fresh state + fresh idempotency key per OPENING (one key per user action, §11.2).
  React.useEffect(() => {
    if (!visible) return
    idemKey.current = newIdempotencyKey()
    const ctl = new AbortController()
    shareGateway.event('share_sheet_opened', target)
    shareGateway.options(target, ctl.signal).then(setActions).catch(() => setActions(shareActions({ ...DEFAULT_SUBJECT, type: target.type })))
    shareGateway.suggestions(target, ctl.signal).then(setRemote).catch(() => setRemote([]))
    return () => ctl.abort()
  }, [visible, target.id, target.type])  // eslint-disable-line react-hooks/exhaustive-deps -- re-run only when the shared item changes

  /* Server-side people search, debounced 250 ms (contract §5.2). An empty query restores the ordered suggestions. */
  React.useEffect(() => {
    if (!visible) return
    const q = query.trim()
    const ctl = new AbortController()
    const id = setTimeout(() => {
      shareGateway.suggestions(target, ctl.signal, q || undefined).then(setRemote).catch(() => { /* keep what is shown */ })
    }, q ? 250 : 0)
    return () => { clearTimeout(id); ctl.abort() }
  }, [query])  // eslint-disable-line react-hooks/exhaustive-deps -- the sheet's own open-effect loads the first page

  /* Older servers return no suggestions: fall back to the chat inbox (recipient ids are then conversation ids — the
     legacy send path posts the short link into each chat). */
  const suggestions = React.useMemo<ShareSuggestion[]>(() => {
    if (remote && remote.length) return remote
    return (conversations || []).slice(0, 24).map((cv: any): ShareSuggestion => ({
      recipient: { type: cv.isGroup ? 'GROUP' : 'USER', id: String(cv.id) },
      name: cv.displayTitle || '', avatarUri: cv.isGroup ? cv.avatarUrl : cv.peer?.profileImage ?? null, isGroup: !!cv.isGroup,
    }))
  }, [remote, conversations])

  /* The server already filtered by `q`; the inbox fallback (older servers) is filtered locally. */
  const shown = React.useMemo(() => {
    const q = query.trim().toLowerCase()
    return q && !(remote && remote.length) ? suggestions.filter(s => s.name.toLowerCase().includes(q)) : suggestions
  }, [suggestions, query, remote])
  const maxRecipients = actions?.maxRecipients ?? MAX_RECIPIENTS

  const toggle = (s: ShareSuggestion) => {
    const k = keyOf(s.recipient)
    setNotice(null)
    setPicked(prev => {
      const next = new Map(prev)
      if (next.has(k)) next.delete(k)
      else {
        if (!validateSelection(next.size + 1, maxRecipients).ok) { setNotice(t('shareui.limit', { max: maxRecipients })); return prev }
        next.set(k, s)
        shareGateway.event('share_recipient_selected', target)
      }
      return next
    })
  }

  /* Reset when the sheet is dismissed (an event), so the next opening starts clean without setState in an effect. */
  const dismiss = () => { setPicked(new Map()); setMessage(''); setQuery(''); setNotice(null); setActions(null); setRemote(null); onClose() }

  const count = picked.size
  const asRequest = [...picked.values()].some(p => p.asRequest)

  const runSend = async (req: SendRequest, isRetry: boolean) => {
    try {
      const res: any = await guard.run(req.idempotencyKey + (isRetry ? ':r' : ''), () => shareGateway.send(req))
      const s = summarize(res)
      if (s.kind === 'all') {
        toast.ok(t('shareui.sent', { count: s.sent }))
        onSent?.(s.sent)
        shareGateway.event('share_sent', target, { count: s.sent })
        return
      }
      const retry = retryRequest(req, s)
      if (s.kind === 'partial') {
        onSent?.(s.sent)
        toast.warn(t('shareui.sentPartial', { sent: s.sent, total: s.total }), retry ? { label: t('shareui.retry'), onPress: () => { void runSend(retry, true) } } : undefined)
      } else {
        toast.error(t('shareui.failed', { names: s.failed.length ? String(s.failed.length) : '' }),
          retry ? { label: t('shareui.retry'), onPress: () => { void runSend(retry, true) } } : undefined)
      }
    } catch {
      toast.error(t('shareui.failed', { names: '' }), { label: t('shareui.retry'), onPress: () => { void runSend(req, true) } })
    }
  }

  const send = () => {
    const sel = validateSelection(count, maxRecipients)
    if (!sel.ok) { if (sel.reason === 'TOO_MANY') setNotice(t('shareui.limit', { max: maxRecipients })); return }
    const req = buildRequest({ type: target.type as SendRequest['contentType'], id: target.id }, [...picked.values()].map(p => p.recipient), message, idemKey.current)
    dismiss()                                              // optimistic: close first, resolve with a toast
    void runSend(req, false)
  }

  const copyLink = async () => {
    try {
      const { url } = await shareGateway.link(target)
      await Clipboard.setStringAsync(url)
      toast.ok(t('shareui.linkCopied'))
      shareGateway.event('share_link_copied', target)
    } catch { toast.error(t('shareui.offline')) }
  }

  const systemShare = async () => {
    try {
      const { url } = await shareGateway.link(target)
      shareGateway.event('share_system_started', target)
      await Share.share({ message: url })
    } catch { /* cancelled or offline: nothing to report */ }
  }

  const reasonText = actions && !actions.chat && !actions.copyLink && !actions.story
    ? (actions.reason === 'SHARING_OFF' ? t('shareui.sharingOff') : t('shareui.notShareable'))
    : null

  const [detent, setDetent] = React.useState<'half' | 'full'>('half')
  const sendBar = actions?.chat ? (
    <View style={styles.footer}>
      {notice ? <Text variant="footnote" tone="danger" align="ui" accessibilityLiveRegion="polite">{notice}</Text> : null}
      {asRequest ? <Text variant="footnote" tone="muted" align="ui">{t('shareui.requestNote')}</Text> : null}
      <Button
        label={count > 0 ? t('shareui.send', { count }) : t('shareui.sendIdle')}
        onPress={send}
        disabled={count === 0}
        block
        quiet
      />
    </View>
  ) : null

  const actionRow: { key: string; icon: IconName; label: string; on: () => void; show: boolean }[] = [
    { key: 'story', icon: 'camera', label: t('shareui.addToStory'), on: () => { shareGateway.event('share_story_started', target); onClose(); onAddToStory?.() }, show: !!actions?.story && !!onAddToStory },
    { key: 'copy', icon: 'link', label: t('shareui.copyLink'), on: copyLink, show: !!actions?.copyLink },
    { key: 'system', icon: 'share', label: t('shareui.shareVia'), on: systemShare, show: !!actions?.system },
    { key: 'qr', icon: 'qr', label: t('shareui.qr'), on: () => { onClose(); onQr?.() }, show: !!actions?.qr && !!onQr },
    { key: 'save', icon: 'bookmark', label: t('shareui.save'), on: () => { onClose(); onSave?.() }, show: !!actions?.save && !!onSave },
  ]

  return (
    <AppSheet
      visible={visible}
      onClose={dismiss}
      title={t('shareui.title')}
      detents={['half', 'full']}
      initialDetent="half"
      header={detent === 'half' ? sendBar : undefined}
      footer={detent === 'full' ? sendBar : undefined}
      onDetentChange={d => setDetent(d === 'full' ? 'full' : 'half')}
      scrollable
    >
      {/* Preview — the item in its TRUE shape (width/height from the metadata), never cropped to a square. */}
      {target.previewUri || target.authorName || target.caption ? (
      <View style={styles.preview}>
        <View style={[styles.thumbWrap, { backgroundColor: c.surfaceSunken, aspectRatio: Math.min(Math.max(target.aspectRatio || 1, 0.56), 1.91) }]}>
          {target.previewUri ? <RemoteImage source={target.previewUri} style={StyleSheet.absoluteFill} contentFit="contain" fallback="hidden" /> : null}
        </View>
        <View style={styles.previewText}>
          {target.authorName ? <Text variant="callout" weight="700" numberOfLines={1}>{target.authorName}</Text> : null}
          {target.caption ? <Text variant="footnote" tone="muted" numberOfLines={2}>{target.caption}</Text> : null}
        </View>
      </View>
      ) : null}

      {reasonText ? (
        <Text variant="body" tone="muted" align="ui" style={styles.reason}>{reasonText}</Text>
      ) : null}

      {actions?.chat ? (
        <>
          <SearchField value={query} onChangeText={setQuery} placeholder={t('shareui.search')} />
          {actions.recipientsMustSeeIt ? <Text variant="footnote" tone="muted" align="ui" style={styles.hint}>{t('shareui.friendsOnly')}</Text> : null}
          <View style={styles.grid} accessibilityRole="list">
            {shown.length === 0 ? <Text variant="body" tone="muted" align="ui">{t('shareui.noResults')}</Text> : null}
            {shown.map(s => {
              const on = picked.has(keyOf(s.recipient))
              return (
                <Touchable
                  key={keyOf(s.recipient)}
                  feedback="none"
                  onPress={() => toggle(s)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={t(on ? 'shareui.selectedA11y' : 'shareui.notSelectedA11y', { name: s.name })}
                  style={styles.cell}
                  noAutoHitSlop
                >
                  <View>
                    <Avatar uri={s.avatarUri} name={s.name} seed={s.recipient.id} size="lg" square={s.isGroup} quiet />
                    {on ? (
                      <View style={[styles.check, { backgroundColor: c.accent, borderColor: c.surfaceRaised }]}>
                        <Icon name="check" size={12} color={c.textOnAccent} />
                      </View>
                    ) : null}
                  </View>
                  <Text variant="footnote" numberOfLines={1} align="center" style={styles.cellName}>{s.name}</Text>
                </Touchable>
              )
            })}
          </View>
          {count > 0 ? (
            <SearchField value={message} onChangeText={setMessage} placeholder={t('shareui.messagePlaceholder')} />
          ) : null}
        </>
      ) : null}

      <View style={styles.actions}>
        {actionRow.filter(a => a.show).map(a => (
          <Touchable key={a.key} feedback="none" onPress={a.on} accessibilityRole="button" accessibilityLabel={a.label} style={styles.action} noAutoHitSlop>
            <View style={[styles.actionIcon, { backgroundColor: c.accentSoft }]}><Icon name={a.icon} size={22} color={c.accentInk} /></View>
            <Text variant="footnote" numberOfLines={2} align="center">{a.label}</Text>
          </Touchable>
        ))}
      </View>
      {extras}
    </AppSheet>
  )
}

const styles = StyleSheet.create({
  preview: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingBottom: space.md },
  thumbWrap: { height: 64, borderRadius: radius.sm, overflow: 'hidden' },
  previewText: { flex: 1, gap: 2 },
  reason: { paddingVertical: space.lg },
  hint: { paddingTop: space.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', paddingVertical: space.md, rowGap: space.md },
  cell: { width: '25%', alignItems: 'center', gap: space.xs },
  cellName: { maxWidth: '92%' },
  check: { position: 'absolute', end: -2, bottom: -2, width: 20, height: 20, borderRadius: 10, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.lg, paddingVertical: space.lg },
  action: { width: 76, alignItems: 'center', gap: space.xs },
  actionIcon: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  footer: { gap: space.sm, paddingTop: space.sm },
})
