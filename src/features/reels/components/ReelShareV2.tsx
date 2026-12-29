/* =========================================================
   The reel's share sheet on the ONE share sheet (features/share). Same props as ReelShareSheet so ReelPager swaps one for the
   other behind EXPO_PUBLIC_SHARE_V2 (default on; "off" keeps the previous sheet). The server decides what is offered
   (GET /share/options → Add to story / Copy link / Share via / QR); the reel-only actions the old sheet carried (Repost,
   Remix, Not interested, Report) ride in the `extras` slot under the action row.
   ========================================================= */
import React from 'react'
import { useRouter } from 'expo-router'
import { ListRow, RowGroup } from '@/shared/ui'
import { ShareSheet } from '@/features/share/components/ShareSheet'
import { viewerOf } from '@/features/reels/components/viewerFields'
import { viewerLang } from '@/features/reels/lib/viewerText'
import { reelText } from '@/features/reels/lib/viewerStrings'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { addReelToStory, type ReelShareSheetProps } from '@/features/reels/components/ReelViewerSheets'

export function ReelShareV2({
  visible, onClose, post, signedIn, isMine, reposted, onShared, onRepost, onNotInterested, onReport, onQr, onRemix,
}: ReelShareSheetProps) {
  const router = useRouter()
  const t = useTheme()
  const lang = viewerLang(t.language)
  const S = reelText(lang)
  const p: any = post
  const v = viewerOf(post)
  const canRepost = signedIn && !isMine && v.permissions?.repost !== false

  const target = React.useMemo(() => ({
    type: 'REEL' as const,
    id: String(p?.id ?? ''),
    previewUri: p?.thumbnailUrl ?? p?.poster ?? p?.media?.[0]?.thumbnailUrl ?? null,
    aspectRatio: p?.aspectRatio ?? (p?.width && p?.height ? p.width / p.height : 9 / 16),
    authorName: p?._author?.full ?? null,
    caption: p?.caption ?? null,
  }), [p])

  if (!p?.id) return null
  const close = (then?: () => void) => () => { onClose(); if (then) setTimeout(then, 90) }
  return (
    <ShareSheet
      visible={visible}
      onClose={onClose}
      target={target}
      onSent={() => onShared(p.id)}
      onAddToStory={signedIn ? () => { void addReelToStory(p, router, S, lang) } : undefined}
      onQr={onQr}
      extras={(
        <RowGroup>
          {canRepost ? <ListRow title={reposted ? S.undoRepost : S.repost} icon="repost" onPress={() => { onRepost(p.id, !reposted); onClose() }} /> : null}
          {onRemix && signedIn ? <ListRow title={S.remix} icon="video" onPress={close(onRemix)} /> : null}
          {!isMine && signedIn ? <ListRow title={S.notInterested} icon="eyeOff" onPress={close(onNotInterested)} /> : null}
          {!isMine && signedIn ? <ListRow title={S.report} icon="flag" destructive onPress={close(onReport)} /> : null}
        </RowGroup>
      )}
    />
  )
}
