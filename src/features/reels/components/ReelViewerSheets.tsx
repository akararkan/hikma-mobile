/* =========================================================
   The Reels viewer's sheets (Nibras_Reels_Viewer_Prompt §5–§8):

     ReelShareSheet    §7.2  recent chats (one tap sends a reel
                             card) · Add to story · Repost ·
                             Copy link · Share via… · Not
                             interested · Report
     ReelReportSheet   §5.8  the existing report reasons; the
                             reel is then hidden for this viewer
     ReelInsightsSheet §8    the creator's own numbers
     ReelSpeedSheet    §5.1  0.5× – 2×
     ReelQualitySheet  §5.1  Auto / Data saver
     ReelDetailsSheet  §4.3  full publish date, sound, tags
     ReelQrSheet       §7.2  P3 QR code of the reel link — save or
                             share the image

   Sheets follow the APP theme (§2: "Sheets follow the app
   theme"), the stage stays dark. Every write goes through the
   new idempotent reels endpoints first and falls back to the
   post endpoints on an older server (404 / 405).
   ========================================================= */
import React from 'react'
import { ScrollView, Share, StyleSheet, View } from 'react-native'
import { useRouter } from 'expo-router'
import QRCode from 'react-native-qrcode-svg'
import { api, errorText } from '@/shared/api'
import * as Clipboard from '@/shared/device/clipboard'
import { File, Paths } from '@/shared/device/file-system'
import * as MediaLibrary from '@/shared/device/media-library-legacy'
import * as Sharing from '@/shared/device/sharing'
import { useChatInbox } from '@/features/messaging/hooks/ChatContext'
import { REPORT_REASONS } from '@/features/settings'
import { sharedAssetPath } from '@/features/stories/components/storyVisual'
import { shareMessageBody } from '@/shared/lib/shareLinks'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { ActionSheet, AppSheet, Avatar, Button, ConfirmSheet, Icon, Sheet, Text, Touchable, toast } from '@/shared/ui'
import { reelTelemetry } from '@/features/reels/components/reelEvents'
import type { ViewPost } from '@/features/reels/components/types'
import { canRemixOf, dataSaverUrlOf, publishedAtOf, viewerOf } from '@/features/reels/components/viewerFields'
import { REEL_SPEEDS, setReelPrefs, useReelPrefs, type ReelSpeed } from '@/features/reels/services/reelPrefs'
import { exactCount, fullPublishDate, handleRun, viewerLang } from '@/features/reels/lib/viewerText'
import { fillText, reelErrorText, reelText } from '@/features/reels/lib/viewerStrings'
import { fileReelReport } from '@/features/reels/components/reelActions'

const isOld = (e: any) => e?.status === 404 || e?.status === 405 || e?.httpStatus === 404 || e?.httpStatus === 405

async function linkOf(postId: string): Promise<string | null> {
  const link: any = await api.posts.shareLink(postId)
  return link?.shortUrl || link?.canonicalUrl || null
}

/** Add to story (§7.2). A newer server makes the story card itself (REELS_VIEWER.md
 *  v2 §G → `storyId`); an older one only counts the share, so the story composer
 *  opens with the reel pre-filled, as before. */
export async function addReelToStory(post: ViewPost, router: ReturnType<typeof useRouter>, S: { storyAdded: string }, lang = 'en'): Promise<void> {
  let storyId: string | null = null
  try {
    const res: any = await api.reels.share(post.id, { target: 'STORY' })
    storyId = res?.storyId ? String(res.storyId) : null
  } catch (e: any) {
    /* Someone else's non-public reel may not go on your story — your audience might
       not be allowed to see it (v2 §G). Say so; do not route around it. */
    if (e?.code === 'SHARE_STORY_NOT_PUBLIC' || e?.code === 'SHARE_DISABLED') { toast.error(reelErrorText(e, lang, errorText(e))); return }
    /* older server or offline — the composer path below still works */
  }
  reelTelemetry.ui(post.id, 'share_target', 'story')
  if (storyId) { toast.ok(S.storyAdded); return }
  router.push({
    pathname: '/story/compose',
    params: {
      linkType: 'LINKED_REEL',
      mediaUrl: sharedAssetPath(post.media?.[0]?.url) ?? '',
      thumbnailUrl: sharedAssetPath(post.media?.[0]?.poster || post.media?.[0]?.url) ?? '',
      title: post.body?.trim() || (post._author?.full ? `Reel by ${post._author.full}` : 'A reel'),
    },
  } as any)
}

/* ------------------------------------------------------------- share */

export interface ReelShareSheetProps {
  visible: boolean
  onClose: () => void
  post: ViewPost | null
  signedIn: boolean
  isMine: boolean
  reposted: boolean
  onShared: (postId: string, shares?: number) => void
  onRepost: (postId: string, next: boolean) => void
  onNotInterested: () => void
  onReport: () => void
  /** P3: show the reel link as a QR code. */
  onQr?: () => void
  /** P3: remix side by side (only when the creator allows it). */
  onRemix?: () => void
}

export function ReelShareSheet({
  visible, onClose, post, signedIn, isMine, reposted, onShared, onRepost, onNotInterested, onReport, onQr, onRemix,
}: ReelShareSheetProps) {
  const t = useTheme()
  const router = useRouter()
  const lang = viewerLang(t.language)
  const S = reelText(lang)
  const { conversations } = useChatInbox()
  const [sent, setSent] = React.useState<Record<string, 'sending' | 'sent'>>({})
  const recent = React.useMemo(() => (conversations || []).slice(0, 10), [conversations])
  const v = viewerOf(post)
  const canRepost = signedIn && !isMine && v.permissions?.repost !== false
  const canShare = v.permissions?.share !== false

  /* Opening the sheet is itself a signal (§9.3 share_open). */
  const postId = post?.id ?? null
  React.useEffect(() => {
    if (visible && postId) reelTelemetry.ui(postId, 'share_open')
  }, [visible, postId])

  const sendTo = async (convo: any) => {
    if (!post) return
    const id = String(convo.id)
    if (sent[id]) return
    setSent(s => ({ ...s, [id]: 'sending' }))
    try {
      try {
        const res: any = await api.reels.share(post.id, { target: 'CHAT', conversationIds: [id] })
        if (res?.failed?.length) throw new Error('send failed')
        onShared(post.id, res?.shares)
      } catch (e: any) {
        if (!isOld(e)) throw e
        /* Older server: a share IS a text message carrying the short link,
           which the bubble unfurls into a reel card (ChatShareScreen grammar). */
        const url = await linkOf(post.id)
        if (!url) throw e
        await api.chat.messages.send(id, { clientNonce: api.chat.newNonce(), type: 'TEXT', body: shareMessageBody(url, '') } as any)
        api.posts.recordShare(post.id).catch(() => {})
        onShared(post.id)
      }
      setSent(s => ({ ...s, [id]: 'sent' }))
      reelTelemetry.ui(post.id, 'share_target', 'chat')
    } catch (e) {
      setSent(s => { const n = { ...s }; delete n[id]; return n })
      toast.error(reelErrorText(e, lang, errorText(e)))
    }
  }

  const copyLink = async () => {
    if (!post) return
    try {
      const url = await linkOf(post.id)
      if (!url) return
      await Clipboard.setStringAsync(url)
      toast.ok(S.linkCopied)
      api.reels.share(post.id, { target: 'LINK' }).catch(() => {})
      reelTelemetry.ui(post.id, 'share_target', 'link')
    } catch (e) { toast.error(errorText(e)) }
  }

  const system = async () => {
    if (!post) return
    try {
      const url = await linkOf(post.id)
      if (!url) return
      const res = await Share.share({ message: url, url })
      if (res.action === Share.sharedAction) {
        try {
          const r: any = await api.reels.share(post.id, { target: 'SYSTEM' })
          onShared(post.id, r?.shares)
        } catch (e) {
          if (isOld(e)) { api.posts.recordShare(post.id).catch(() => {}); onShared(post.id) }
        }
        reelTelemetry.interaction(post.id, 'share')
      }
    } catch (e) { toast.error(errorText(e)) }
  }

  const toStory = () => {
    if (!post) return
    const target = post
    onClose()
    setTimeout(() => { void addReelToStory(target, router, S, lang) }, 90)
  }

  const moreChats = async () => {
    if (!post) return
    const url = await linkOf(post.id).catch(() => null)
    if (!url) return
    onClose()
    router.push({ pathname: '/chat/share', params: { url, kind: 'post', recordId: post.id, label: post._author?.full ? `Reel by ${post._author.full}` : 'Reel' } })
  }

  return (
    <AppSheet visible={visible} onClose={onClose} title={S.share} detents={['half', 'full']} initialDetent="half">
      <View style={{ paddingBottom: space.lg, gap: space.md }}>
        {signedIn && canShare && recent.length ? (
          <View style={{ gap: space.xs2 }}>
            <Text variant="footnote" weight="600" tone="muted" style={{ paddingHorizontal: space.xl }}>{S.sendTo}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chatRow}>
              {recent.map((c: any) => {
                const state = sent[String(c.id)]
                return (
                  <Touchable
                    key={String(c.id)}
                    onPress={() => { void sendTo(c) }}
                    disabled={!!state}
                    feedback="dim"
                    accessibilityRole="button"
                    accessibilityLabel={state === 'sent' ? fillText(S.sentTo, { handle: c.displayTitle || '' }) : `${S.sendTo} ${c.displayTitle || ''}`}
                    style={styles.chat}
                  >
                    <Avatar uri={c.avatarUrl} name={c.displayTitle} seed={c.id} size={52} />
                    <Text variant="caption" tone={state === 'sent' ? 'accent' : 'secondary'} align="center" numberOfLines={1}>
                      {state === 'sent' ? '✓ ' : ''}{c.displayTitle || ''}
                    </Text>
                  </Touchable>
                )
              })}
              <Touchable onPress={() => { void moreChats() }} feedback="dim" accessibilityRole="button" accessibilityLabel={S.sendTo} style={styles.chat}>
                <View style={[styles.moreBubble, { backgroundColor: t.colors.surfaceSunken }]}>
                  <Icon name="more" size={22} color={t.colors.text} />
                </View>
                <Text variant="caption" tone="secondary" align="center" numberOfLines={1}>{S.more}</Text>
              </Touchable>
            </ScrollView>
          </View>
        ) : null}

        <View style={styles.tiles}>
          {signedIn ? <Tile icon="add" label={S.addToStory} onPress={toStory} disabled={!canShare} /> : null}
          {canRepost ? (
            <Tile
              icon="repost"
              label={reposted ? S.undoRepost : S.repost}
              onPress={() => { if (post) { onRepost(post.id, !reposted); onClose() } }}
            />
          ) : null}
          <Tile icon="link" label={S.copyLink} onPress={() => { void copyLink() }} disabled={!canShare} />
          <Tile icon="share" label={S.otherApps} onPress={() => { void system() }} disabled={!canShare} />
          {onQr ? <Tile icon="qr" label={S.qrCode} onPress={() => { onClose(); setTimeout(onQr, 90) }} disabled={!canShare} /> : null}
          {onRemix && signedIn && !isMine && canRemixOf(post) ? (
            <Tile icon="video" label={S.remix} onPress={() => { onClose(); setTimeout(onRemix, 90) }} />
          ) : null}
        </View>

        {!isMine ? (
          <View style={{ paddingHorizontal: space.xl, gap: space.xs }}>
            {signedIn ? (
              <Touchable onPress={() => { onClose(); onNotInterested() }} feedback="dim" accessibilityRole="button" style={styles.listRow}>
                <Icon name="close" size={18} color={t.colors.textSecondary} />
                <Text variant="callout">{S.notInterested}</Text>
              </Touchable>
            ) : null}
            <Touchable onPress={() => { onClose(); onReport() }} feedback="dim" accessibilityRole="button" style={styles.listRow}>
              <Icon name="flag" size={18} color={t.colors.danger} />
              <Text variant="callout" tone="danger">{S.report}</Text>
            </Touchable>
          </View>
        ) : null}
      </View>
    </AppSheet>
  )
}

function Tile({ icon, label, onPress, disabled }: { icon: any; label: string; onPress: () => void; disabled?: boolean }) {
  const t = useTheme()
  return (
    <Touchable
      onPress={onPress}
      disabled={disabled}
      feedback="dim"
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[styles.tile, disabled ? { opacity: 0.4 } : null]}
    >
      <View style={[styles.tileIcon, { backgroundColor: t.colors.surfaceSunken }]}>
        <Icon name={icon} size={20} color={t.colors.text} />
      </View>
      <Text variant="caption" tone="secondary" align="center" numberOfLines={2}>{label}</Text>
    </Touchable>
  )
}

/* ------------------------------------------------------------- QR (P3) */

export function ReelQrSheet({ visible, onClose, post }: { visible: boolean; onClose: () => void; post: ViewPost | null }) {
  const t = useTheme()
  const lang = viewerLang(t.language)
  const S = reelText(lang)
  const [link, setLink] = React.useState<{ id: string; url: string | null } | null>(null)
  const qr = React.useRef<any>(null)
  const [busy, setBusy] = React.useState(false)
  const postId = post?.id ?? null

  React.useEffect(() => {
    if (!visible || !postId) return
    let alive = true
    linkOf(postId)
      .then(url => { if (alive) setLink({ id: postId, url }) })
      .catch(() => { if (alive) setLink({ id: postId, url: null }) })
    return () => { alive = false }
  }, [visible, postId])
  const url = link?.id === postId ? link?.url ?? null : null

  /* The QR as a PNG in the app cache: react-native-svg renders it to base64. */
  const pngFile = (): Promise<string> => new Promise((resolve, reject) => {
    if (!qr.current?.toDataURL) { reject(new Error('qr not ready')); return }
    qr.current.toDataURL((data: string) => {
      try {
        const file = new File(Paths.cache, `nibras-reel-${postId}-qr.png`)
        if (file.exists) file.delete()
        file.create()
        file.write(data, { encoding: 'base64' })
        resolve(file.uri)
      } catch (e) { reject(e) }
    })
  })

  const saveImage = async () => {
    if (busy) return
    setBusy(true)
    try {
      const perm = await MediaLibrary.requestPermissionsAsync()
      if (!perm.granted) { toast.warn(S.photoAccess); return }
      await MediaLibrary.saveToLibraryAsync(await pngFile())
      toast.ok(S.savedToPhotos)
    } catch (e: any) { toast.error(e?.status != null ? errorText(e) : S.actionFailed) } finally { setBusy(false) }
  }

  const shareImage = async () => {
    if (busy || !postId) return
    setBusy(true)
    try {
      const uri = await pngFile()
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: 'image/png' })
      else if (url) await Share.share({ message: url, url })
      api.reels.share(postId, { target: 'SYSTEM' }).catch(() => {})
      reelTelemetry.ui(postId, 'share_target', 'qr')
    } catch (e: any) { toast.error(e?.status != null ? errorText(e) : S.actionFailed) } finally { setBusy(false) }
  }

  return (
    <Sheet visible={visible} onClose={onClose} title={S.qrCode} maxHeightRatio={0.75}>
      <View style={{ alignItems: 'center', paddingHorizontal: space.xl, paddingBottom: space.lg, gap: space.md }}>
        <Text variant="callout" tone="secondary" align="center">{S.qrTitle}</Text>
        <View
          style={[styles.qrPlate, { backgroundColor: t.colors.qrPlate }]}
          accessible
          accessibilityRole="image"
          accessibilityLabel={url ? `${S.qrCode}: ${url}` : S.qrCode}
        >
          {url ? (
            <QRCode value={url} size={208} color={t.colors.qrInk} backgroundColor={t.colors.qrPlate} ecl="M" getRef={(c: any) => { qr.current = c }} />
          ) : (
            <View style={{ width: 208, height: 208 }} />
          )}
        </View>
        {url ? <Text variant="footnote" tone="muted" align="center" numberOfLines={1}>{url}</Text> : null}
        <View style={{ flexDirection: 'row', gap: space.sm, alignSelf: 'stretch' }}>
          <Button label={S.qrSave} onPress={() => { void saveImage() }} variant="secondary" size="md" disabled={!url || busy} style={{ flex: 1 }} />
          <Button label={S.qrShare} onPress={() => { void shareImage() }} variant="secondary" size="md" disabled={!url || busy} style={{ flex: 1 }} />
        </View>
      </View>
    </Sheet>
  )
}

/* ------------------------------------------------------------- report */

export function ReelReportSheet({ visible, onClose, post, onReported }: {
  visible: boolean
  onClose: () => void
  post: ViewPost | null
  /** The reel is hidden for this viewer after a report (§5.8). */
  onReported: (postId: string) => void
}) {
  const t = useTheme()
  const lang = viewerLang(t.language)
  const S = reelText(lang)
  const [busy, setBusy] = React.useState<string | null>(null)
  /* After a report the server may say "you can block this creator": ask once, plainly. */
  const [offer, setOffer] = React.useState<{ authorId: string; handle: string } | null>(null)
  const [blocking, setBlocking] = React.useState(false)
  const postId = post?.id ?? null
  React.useEffect(() => { if (visible && postId) reelTelemetry.ui(postId, 'report_open') }, [visible, postId])

  const submit = async (reason: string) => {
    if (!post) return
    const handle = handleRun(viewerOf(post).handle || post._author.handle || '')
    const authorId = post.author
    setBusy(reason)
    try {
      const res = await fileReelReport(post.id, reason)
      reelTelemetry.feedback(post.id, 'report', reason)
      onClose()
      toast.ok(S.reportThanks)
      onReported(post.id)
      if (res.canBlock && authorId) setTimeout(() => setOffer({ authorId, handle }), 350)
    } catch (e) { toast.error(reelErrorText(e, lang, errorText(e))) } finally { setBusy(null) }
  }

  const block = async () => {
    if (!offer) return
    setBlocking(true)
    try {
      await api.users.block(offer.authorId)
      toast.ok(fillText(S.blockDone, { handle: offer.handle }))
      setOffer(null)
    } catch (e) { toast.error(errorText(e)) } finally { setBlocking(false) }
  }

  return (
    <>
      <ActionSheet
        visible={visible}
        onClose={onClose}
        title={S.reportTitle}
        subtitle={S.reportSubtitle}
        actions={(REPORT_REASONS as string[][]).map(([value, label]) => ({
          label, disabled: !!busy, onPress: () => { void submit(value) },
        }))}
      />
      <ConfirmSheet
        visible={!!offer}
        onClose={() => setOffer(null)}
        title={fillText(S.blockTitle, { handle: offer?.handle ?? '' })}
        message={S.blockMessage}
        confirmLabel={S.blockConfirm}
        cancelLabel="Not now"
        destructive
        icon="block"
        loading={blocking}
        onConfirm={() => { void block() }}
      />
    </>
  )
}

/* ------------------------------------------------------------- insights */

export function ReelInsightsSheet({ visible, onClose, post }: { visible: boolean; onClose: () => void; post: ViewPost | null }) {
  const t = useTheme()
  const lang = viewerLang(t.language)
  const S = reelText(lang)
  const [data, setData] = React.useState<{ id: string; v: Record<string, any> | null } | null>(null)
  const postId = post?.id ?? null
  React.useEffect(() => {
    if (!visible || !postId) return
    let alive = true
    api.reels.insights(postId)
      .then(v => { if (alive) setData({ id: postId, v }) })
      .catch(() => { if (alive) setData({ id: postId, v: null }) })
    return () => { alive = false }
  }, [visible, postId])
  const ins = data?.id === postId ? data?.v : null
  const fmt = (n: any) => exactCount(Number(n) || 0, lang)
  const mins = (ms: any) => `${Math.round((Number(ms) || 0) / 60000)} min`
  const pct = (r: any) => `${Math.round((Number(r) || 0) * 100)}%`
  /* Backend REELS_VIEWER.md §2 Insights: views, qualifiedViews, totalWatchMs,
     avgWatchRatio, completionRate, likes, comments, shares, saves, reposts,
     followersGained, retention[{fromPct,toPct,viewers}]. */
  const rows: [string, string][] = post ? [
    [S.views, fmt(ins?.views ?? post.views)],
    [S.watchTime, mins(ins?.totalWatchMs ?? ins?.watchTimeMs)],
    [S.likes, fmt(ins?.likes ?? post.likes)],
    [S.comments, fmt(ins?.comments ?? post.comments)],
    [S.shares, fmt(ins?.shares ?? post.shares)],
    [S.saves, fmt(ins?.saves ?? post.saves)],
    [S.followersGained, fmt(ins?.followersGained ?? 0)],
  ] : []
  if (ins?.reposts != null) rows.push([S.repost, fmt(ins.reposts)])
  if (ins?.avgWatchRatio != null) rows.push([S.avgWatch, pct(ins.avgWatchRatio)])
  if (ins?.completionRate != null) rows.push([S.completion, pct(ins.completionRate)])
  const retention: { fromPct: number; toPct: number; viewers: number }[] = Array.isArray(ins?.retention) ? ins.retention : []
  const top = Math.max(1, ...retention.map(b => Number(b.viewers) || 0))
  return (
    <Sheet visible={visible} onClose={onClose} title={S.insights} maxHeightRatio={0.7}>
      <View style={{ paddingHorizontal: space.xl, paddingBottom: space.lg, gap: space.sm }}>
        {rows.map(([k, val]) => (
          <View key={k} style={styles.statRow} accessible accessibilityLabel={`${k}: ${val}`}>
            <Text variant="callout" tone="secondary">{k}</Text>
            <Text variant="callout" weight="700">{val}</Text>
          </View>
        ))}
        {retention.length ? (
          /* P2 retention graph: how many views reached each tenth of the reel.
             Brand blue bars; the numbers are in each bar's reader label. */
          <View style={styles.retention} accessibilityRole="summary">
            {retention.map(b => (
              <View
                key={b.fromPct}
                style={styles.retBarWrap}
                accessible
                accessibilityLabel={`${b.fromPct}%: ${fmt(b.viewers)}`}
              >
                <View style={[styles.retBar, { height: `${Math.max(4, Math.round((Number(b.viewers) || 0) / top * 100))}%`, backgroundColor: t.colors.accent }]} />
              </View>
            ))}
          </View>
        ) : null}
        <Text variant="footnote" tone="muted" align="ui">{S.insightsNote}</Text>
      </View>
    </Sheet>
  )
}

/* ------------------------------------------------------------- playback */

export function ReelSpeedSheet({ visible, onClose, postId }: { visible: boolean; onClose: () => void; postId: string | null }) {
  const t = useTheme()
  const S = reelText(viewerLang(t.language))
  const prefs = useReelPrefs()
  return (
    <ActionSheet
      visible={visible}
      onClose={onClose}
      title={S.speed}
      actions={REEL_SPEEDS.map((sp: ReelSpeed) => ({
        label: (prefs.speed === sp ? '✓ ' : '') + fillText(S.speedValue, { speed: sp }),
        onPress: () => {
          setReelPrefs({ speed: sp })
          if (postId) reelTelemetry.ui(postId, 'speed_change', sp)
        },
      }))}
    />
  )
}

export function ReelQualitySheet({ visible, onClose, postId, post }: { visible: boolean; onClose: () => void; postId: string | null; post?: ViewPost | null }) {
  const t = useTheme()
  const S = reelText(viewerLang(t.language))
  const prefs = useReelPrefs()
  const pick = (dataSaver: boolean) => {
    setReelPrefs({ dataSaver })
    if (postId) reelTelemetry.ui(postId, 'quality_change', dataSaver ? 'data_saver' : 'auto')
    /* Data saver plays the server's lower rendition. A reel that only has one quality has nothing
       lower to play, so say so instead of pretending the switch did something. */
    if (dataSaver && post && !dataSaverUrlOf(post)) toast.info(S.qualityNoLower)
  }
  return (
    <ActionSheet
      visible={visible}
      onClose={onClose}
      title={S.quality}
      actions={[
        { label: (!prefs.dataSaver ? '✓ ' : '') + S.qualityAuto, onPress: () => pick(false) },
        { label: (prefs.dataSaver ? '✓ ' : '') + S.qualityDataSaver, onPress: () => pick(true) },
      ]}
    />
  )
}

export function ReelDetailsSheet({ visible, onClose, post }: { visible: boolean; onClose: () => void; post: ViewPost | null }) {
  const t = useTheme()
  const lang = viewerLang(t.language)
  const S = reelText(lang)
  const v = viewerOf(post)
  const published = fullPublishDate(publishedAtOf(post), lang)
  const edited = v.editedAt ? fullPublishDate(v.editedAt, lang) : null
  const sound = v.sound?.hasAudio === false ? S.noSound : (post?.soundName || v.sound?.title || 'Original audio')
  const tags = v.tags.length ? v.tags.map(x => `#${x}`).join('  ') : null
  return (
    <Sheet visible={visible} onClose={onClose} title={S.details} maxHeightRatio={0.6}>
      <View style={{ paddingHorizontal: space.xl, paddingBottom: space.lg, gap: space.md }}>
        <Detail label={S.published} value={published} />
        {edited ? <Detail label={S.edited} value={edited} /> : null}
        <Detail label={S.sound} value={v.sound?.authorHandle ? `${sound} · ${handleRun(v.sound.authorHandle)}` : sound} />
        {tags ? <Detail label={S.tags} value={tags} /> : null}
      </View>
    </Sheet>
  )
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ gap: 2 }} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text variant="footnote" tone="muted" align="ui">{label}</Text>
      <Text variant="callout" align="ui">{value}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  chatRow: { paddingHorizontal: space.xl, gap: space.md },
  chat: { width: 64, alignItems: 'center', gap: space.xs },
  moreBubble: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: space.lg, rowGap: space.md },
  tile: { width: '25%', alignItems: 'center', gap: space.xs, minHeight: 44 },
  tileIcon: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 44 },
  statRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 32 },
  retention: { flexDirection: 'row', alignItems: 'flex-end', height: 72, gap: 4, marginTop: space.sm },
  retBarWrap: { flex: 1, height: '100%', justifyContent: 'flex-end' },
  retBar: { width: '100%', borderTopLeftRadius: 3, borderTopRightRadius: 3 },
  qrPlate: { padding: space.md, borderRadius: 12 },
})
