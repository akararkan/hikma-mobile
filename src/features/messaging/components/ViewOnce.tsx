/* =========================================================
   View-once photos and voice messages (backend
   CHAT_MEDIA_LOCATION.md §15.2), plus the placeholder for a
   media ref whose bytes are gone (§15.1 state DELETED/BLOCKED).

   A view-once ref never carries a url — for anyone, the sender
   included. The recipient opens it ONCE through
   POST /chat/attachments/{id}/view-once/open, which answers a
   URL that lives ~60 s. After that the bubble reads "Opened".

   HONEST LIMIT (the spec insists the client says it): a
   screenshot or another camera cannot be prevented. The label
   is shown on the tile, in the viewer and in the composer.
   ========================================================= */
import React from 'react'
import { Modal, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { api, codeOf } from '@/shared/api'
import { withAlpha } from '@/shared/theme/colors'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Icon, IconButton, Text, Touchable, toast } from '@/shared/ui'
import { RemoteImage } from '@/shared/ui/RemoteImage'
import { chatError } from '@/features/messaging/services/chatErrors'
import { chatVoice } from '@/features/messaging/components/chatVoicePlayer'
import { markViewOnce, viewOnceStatusOf, type ViewOnceStatus as Status } from '@/features/messaging/lib/viewOnce'

export const VIEW_ONCE_LABEL = 'View once — it disappears after it’s opened. Screenshots can’t be prevented.'

export function ViewOnceTile({ media, mine, messageId, fg, fgMuted }: {
  media: any
  mine: boolean
  messageId: string
  fg: string
  fgMuted: string
}) {
  const t = useTheme()
  const c = t.colors
  const [, force] = React.useReducer((n: number) => n + 1, 0)
  const [busy, setBusy] = React.useState(false)
  const [photo, setPhoto] = React.useState<{ url: string; width?: number | null; height?: number | null } | null>(null)
  const status = viewOnceStatusOf(media, mine)
  const isVoice = media?.kind === 'VOICE'
  const what = isVoice ? 'Voice message' : 'Photo'

  const mark = (s: Status) => {
    markViewOnce(media?.attachmentId, s)
    force()
  }

  const open = async () => {
    if (busy || !media?.attachmentId) return
    setBusy(true)
    try {
      const r = await api.chatPlus.attachments.openViewOnce(String(media.attachmentId))
      mark('OPENED')
      if (r.kind === 'VOICE') chatVoice.toggle(`vo:${messageId}`, r.url, r.durationMs ?? media?.durationMs)
      else setPhoto({ url: r.url, width: r.width, height: r.height })
    } catch (e) {
      const code = codeOf(e)
      if (code === 'VIEW_ONCE_ALREADY_OPENED') mark('OPENED')
      else if (code === 'VIEW_ONCE_EXPIRED') mark('EXPIRED')
      else toast.error(chatError(e, 'Could not open this message'))
    } finally {
      setBusy(false)
    }
  }

  const statusText = status === 'AVAILABLE' ? `Tap to ${isVoice ? 'play' : 'view'}`
    : status === 'OPENED' ? 'Opened'
    : status === 'EXPIRED' ? 'Expired'
    : 'Not opened yet'
  const live = status === 'AVAILABLE' && !mine

  return (
    <>
      <Touchable
        onPress={live ? () => { void open() } : undefined}
        disabled={!live || busy}
        feedback="dim"
        noAutoHitSlop
        accessibilityRole={live ? 'button' : undefined}
        accessibilityLabel={`${what}, view once. ${statusText}. Screenshots can’t be prevented.`}
        style={[styles.tile, { backgroundColor: withAlpha(fg, 0.1), borderColor: withAlpha(fg, live ? 0.4 : 0.18) }]}
      >
        <View style={[styles.badge, { borderColor: live ? c.accent : withAlpha(fg, 0.35) }]}>
          <Icon name={status === 'EXPIRED' ? 'hourglass' : status === 'OPENED' ? 'eyeOff' : 'eye'} size={16} color={live ? c.accent : fgMuted} />
        </View>
        <View style={styles.flex}>
          <Text variant="subhead" weight="semibold" color={fg} numberOfLines={1}>{`${what} · View once`}</Text>
          <Text variant="caption" color={fgMuted} numberOfLines={1}>{busy ? 'Opening…' : statusText}</Text>
        </View>
      </Touchable>

      <Modal visible={!!photo} transparent={false} animationType="fade" onRequestClose={() => setPhoto(null)} statusBarTranslucent>
        <View style={{ flex: 1, direction: t.dir }}>
          <ViewOncePhoto photo={photo} onClose={() => setPhoto(null)} />
        </View>
      </Modal>
    </>
  )
}

function ViewOncePhoto({ photo, onClose }: { photo: { url: string; width?: number | null; height?: number | null } | null; onClose: () => void }) {
  const insets = useSafeAreaInsets()
  const t = useTheme()
  if (!photo) return null
  const ratio = photo.width && photo.height ? photo.width / photo.height : 3 / 4
  return (
    <View style={[styles.viewer, { paddingTop: insets.top, paddingBottom: insets.bottom + space.md }]}>
      <View style={styles.viewerBar}>
        <IconButton name="close" accessibilityLabel="Close" onPress={onClose} surface="overlay" color={t.colors.overlayText} />
      </View>
      <View style={styles.viewerBody}>
        <RemoteImage
          source={photo.url}
          style={{ width: '100%', aspectRatio: ratio }}
          contentFit="contain"
          fallback="overlay"
          fallbackLabel="This photo is no longer available"
          accessibilityLabel="View-once photo"
        />
      </View>
      <Text variant="caption" color={withAlpha(t.colors.overlayText, 0.8)} align="center" style={styles.viewerNote}>
        {VIEW_ONCE_LABEL}
      </Text>
    </View>
  )
}

/** A media ref whose bytes are gone (deleted for everyone, expired, taken down, blocked by a later scan). */
export function GoneMedia({ media, fg, fgMuted }: { media: any; fg: string; fgMuted: string }) {
  const blocked = String(media?.state || '').toUpperCase() === 'BLOCKED'
  const text = blocked ? 'This file is no longer available' : 'File deleted'
  return (
    <View style={[styles.tile, styles.gone, { borderColor: withAlpha(fg, 0.18) }]} accessible accessibilityLabel={text}>
      <Icon name={blocked ? 'block' : 'trash'} size={16} color={fgMuted} />
      <Text variant="subhead" color={fgMuted} style={styles.italic}>{text}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  tile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingVertical: space.sm,
    paddingHorizontal: space.md,
    borderWidth: StyleSheet.hairlineWidth,
    minHeight: 52,
  },
  gone: { backgroundColor: 'transparent' },
  italic: { fontStyle: 'italic' },
  badge: {
    width: 32,
    height: 32,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flex: { flex: 1, minWidth: 0 },
  viewer: { flex: 1, backgroundColor: '#000' },
  viewerBar: { flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: space.sm },
  viewerBody: { flex: 1, justifyContent: 'center' },
  viewerNote: { paddingHorizontal: space.lg },
})
