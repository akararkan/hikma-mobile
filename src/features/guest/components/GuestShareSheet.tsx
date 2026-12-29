/* =========================================================
   The share sheet for a person without an account
   (docs/guest/BRIEF.md 4.3: share_link and copy_link are OPEN).

   Three rows:
     Copy link                          open: the public link to the clipboard
     Share with other apps              open: the phone's own share sheet, with the public link
     Send to a friend in Nibras         gated: needs an account (gate.share)

   It reads no chat inbox and calls no authenticated endpoint: the link
   is built on the phone from the web origin and the thing's id or the
   person's username (lib/publicLink.ts). Square, like the rest of guest mode.
   ========================================================= */
import React from 'react'
import { Share, View } from 'react-native'
import { AppSheet, ListRow, RowGroup, toast } from '@/shared/ui'
import * as Clipboard from '@/shared/device/clipboard'
import { WEB_ORIGIN } from '@/shared/platform/env'
import { requireAccount } from '@/shared/session/gatePort'
import { SquareCorners } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { DEFAULT_LINK_HOSTS } from '@/features/share/lib/linkParse'
import { publicLink, type ShareSubject } from '../lib/publicLink'
import { useGuestText } from '../lib/useGuestText'
import { useOverlayHold } from '../hooks/useGateState'

/** The web address links point at: the configured origin, else the app's default link host. */
const origin = (): string => WEB_ORIGIN || `https://${DEFAULT_LINK_HOSTS[0]}`

export function GuestShareSheet({ subject, onClose }: { subject: ShareSubject | null; onClose: () => void }) {
  const { t } = useGuestText()
  const visible = !!subject
  useOverlayHold(visible)
  const link = subject ? publicLink(origin(), subject) : null

  const copy = async () => {
    if (!link) { toast.error(t('share.failed')); return }
    try { await Clipboard.setStringAsync(link); toast.ok(t('share.copied')); onClose() } catch { toast.error(t('share.failed')) }
  }
  const osShare = async () => {
    if (!link) { toast.error(t('share.failed')); return }
    onClose()
    try { await Share.share({ message: link }) } catch { /* the person closed the phone's sheet */ }
  }
  const inApp = () => {
    onClose()
    if (!subject) return
    requireAccount('share_to_chat', { kind: subject.kind, id: subject.id })
  }

  return (
    <SquareCorners>
      <AppSheet visible={visible} onClose={onClose} title={t('share.title')} detents={['fit']}>
        <View style={{ paddingHorizontal: space.md2, paddingBottom: space.lg }}>
          <RowGroup inset={0}>
            <ListRow title={t('share.copy')} icon="link" onPress={() => { void copy() }} minHeight={56} />
            <ListRow title={t('share.os')} icon="share" onPress={() => { void osShare() }} minHeight={56} />
            <ListRow title={t('share.inApp')} icon="send" onPress={inApp} minHeight={56} />
          </RowGroup>
        </View>
      </AppSheet>
    </SquareCorners>
  )
}
