/* =========================================================
   The '⋯' menu (Reels Viewer §5.7).

   Viewer: Copy link · Captions · Playback speed · Quality ·
   Picture in picture · Translate caption · Download (when the
   creator allows it) · Remix (likewise) · QR code · Why am I
   seeing this · Not interested · Hide this creator's reels ·
   Mute · Block · Report · Details · Auto-scroll. Creator: Edit
   caption · Insights · Who can comment · Allow downloads ·
   Allow remixes · Hide like count · Pin to profile · Archive ·
   Delete (confirmed). Unfollow lives here too — never as an
   accidental tap on the reel (§5.4).

   "Why am I seeing this?" is not a placeholder either — the
   ranking formula is documented, so the explainer states it
   rather than waving at "your activity".
   ========================================================= */
import React from 'react'
import { StyleSheet, TextInput, View } from 'react-native'
import { useRouter } from 'expo-router'
import { api, errorText } from '@/shared/api'
import { REPORT_REASONS } from '@/features/settings'
import { isBlocked, moderationText } from '@/features/moderation/services/moderationLabels'
import { announceHeld } from '@/features/textmod'
import { WhySeeingThisSheet } from '@/features/feeds/components/WhySeeingThisSheet'
import { ActionSheet, Button, ConfirmSheet, Sheet, Text, toast, useSheetState } from '@/shared/ui'
import type { IconName } from '@/shared/ui'
import { notePostDeleted, notePostEdited } from '@/features/feeds/components/postTombstones'
import { setback, shape, space } from '@/shared/theme/tokens'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { reelTelemetry } from '@/features/reels/components/reelEvents'
import type { ViewPost } from '@/features/reels/components/types'
import { canDownloadOf, canRemixOf, viewerOf } from '@/features/reels/components/viewerFields'
import { pipSupported, startPip } from '@/features/reels/components/pip'
import { downloadReel } from '@/features/reels/components/reelDownload'
import { toggleCaptionTranslation, useCaptionTranslation } from '@/features/reels/components/captionTranslations'
import { copyReelLink, fileReelReport, translateCaption } from '@/features/reels/components/reelActions'
import { addReelToStory } from '@/features/reels/components/ReelViewerSheets'
import { setReelPrefs, useReelPrefs } from '@/features/reels/services/reelPrefs'
import { reelMenuPlan, type MenuId } from '@/features/reels/lib/reelMenu'
import { fillText, reelErrorText, reelText } from '@/features/reels/lib/viewerStrings'
import { cleanHandle, handleRun, viewerLang } from '@/features/reels/lib/viewerText'

export interface ReelMoreSheetProps {
  visible: boolean
  onClose: () => void
  post: ViewPost | null
  isMine: boolean
  isFollowing: boolean | null
  onDeleted: (id: string) => void
  /** The edited post, merged back into the pager's list. */
  onEdited: (post: ViewPost) => void
  onShare: () => void
  onUnfollow: () => void
  /** "Not interested" / "Show fewer like this" / "Hide this creator's reels" — the pager tells the engine and moves on. */
  onFeedback?: (kind: 'not_interested' | 'show_fewer' | 'hide_creator') => void
  onDetails?: () => void
  onSpeed?: () => void
  onQuality?: () => void
  onInsights?: () => void
  /** The shared report sheet (the reel is then hidden for this viewer). */
  onReport?: () => void
  /** P3: the reel link as a QR code. */
  onQr?: () => void
  /** P3: open the remix screen (only offered when the creator allows remixes). */
  onRemix?: () => void
  /** Save to a collection (the app's own save-to-collection screen). */
  onSaveToCollection?: () => void
  /** After a block / mute: drop every reel of this creator from the pager, quietly. */
  onRemoveAuthor?: (authorId: string) => void
  /** The viewer is signed in (account actions are offered). Defaults to whether `onFeedback` is wired. */
  signedIn?: boolean
}

type CommentsWho = 'EVERYONE' | 'FOLLOWERS' | 'OFF'

export function ReelMoreSheet({
  visible, onClose, post, isMine, isFollowing, onDeleted, onEdited, onShare, onUnfollow, onFeedback,
  onDetails, onSpeed, onQuality, onInsights, onReport, onQr, onRemix, onSaveToCollection, onRemoveAuthor,
  signedIn: signedInProp,
}: ReelMoreSheetProps) {
  const t = useTheme()
  const lang = viewerLang(t.language)
  const S = reelText(lang)
  const prefs = useReelPrefs()
  const v = viewerOf(post)
  const translation = useCaptionTranslation(post?.id ?? '')
  const handle = cleanHandle(v.handle || post?._author.handle || '')
  const handleLabel = handleRun(handle)
  const whoCanComment = useSheetState()
  const router = useRouter()
  const report = useSheetState()
  const why = useSheetState()
  const confirmDelete = useSheetState()
  const confirmBlock = useSheetState()
  const confirmArchive = useSheetState()
  const editSheet = useSheetState()
  const [deleting, setDeleting] = React.useState(false)
  const [blocking, setBlocking] = React.useState(false)
  const [archiving, setArchiving] = React.useState(false)
  const [reporting, setReporting] = React.useState<string | null>(null)
  const [caption, setCaption] = React.useState('')
  const [saving, setSaving] = React.useState(false)
  const [blocked, setBlocked] = React.useState<string | null>(null)
  const signedIn = signedInProp ?? !!onFeedback

  /* ---- read-back: a creator change is only real once the card shows it ---- */
  const refreshReel = async (fallback?: Partial<ViewPost>) => {
    if (!post) return
    try {
      const fresh = (await api.reels.item(post.id)) as ViewPost
      /* Only what a creator tool can change comes from the re-read. The reels endpoint carries no sound, overlay,
         place or view count, so spreading the whole card over the playing reel stopped its music and dropped its
         text overlay. */
      onEdited({
        ...post,
        body: fresh.body ?? post.body,
        likes: fresh.likes ?? post.likes,
        comments: fresh.comments ?? post.comments,
        shares: fresh.shares ?? post.shares,
        _viewer: (fresh as any)._viewer ?? (post as any)._viewer,
      } as ViewPost)
    } catch {
      if (fallback) onEdited({ ...post, ...fallback } as ViewPost)
    }
  }

  const failText = (e: any) =>
    (e?.status === 404 || e?.status === 405) && !e?.code ? S.notAvailableYet : reelErrorText(e, lang, errorText(e))

  /* Creator tools (§8) — PATCH /reels/{id} etc.; the card is re-read afterwards so the screen matches the server. */
  const creator = async (fn: () => Promise<any>, ok: string, fallback?: Partial<ViewPost>) => {
    try {
      const res = await fn()
      if (announceHeld(res)) return
      await refreshReel(fallback)
      toast.ok(ok)
    } catch (e: any) {
      toast.error(failText(e))
    }
  }

  const openEditor = () => {
    setCaption(post?.body ?? '')
    setBlocked(null)
    editSheet.open()
  }

  const saveCaption = async () => {
    if (!post) return
    setSaving(true)
    setBlocked(null)
    try {
      const text = caption.trim()
      const res = await api.posts.edit(post.id, { textContent: text })
      /* Held for review: the old caption keeps serving; do not broadcast or show the new one. */
      if (announceHeld(res)) { editSheet.close(); return }
      /* Home's reels row, the profile grid and Saved hold this reel too. */
      notePostEdited({ id: post.id, body: text })
      await refreshReel({ body: text })
      editSheet.close()
      toast.ok(S.captionUpdated)
    } catch (e: any) {
      /* A refusal keeps the draft and offers no retry — resubmitting the same
         words can only fail the same way. */
      if (isBlocked(e)) setBlocked(moderationText(e))
      else toast.error(errorText(e))
    } finally {
      setSaving(false)
    }
  }

  /* The sheet and /story/compose are both modals, so the sheet has to be gone
     before the composer is pushed — the same close-then-push beat the post
     share sheet uses for Repost. */
  const shareToStory = () => {
    if (!post) return
    const target = post
    setTimeout(() => { void addReelToStory(target, router, S, lang) }, 90)
  }

  const pip = async () => {
    if (!post) return
    if (!(await startPip(post.id))) toast.info(S.pipUnavailable)
  }

  const togglePermission = (key: 'download' | 'remix') => {
    if (!post) return
    const next = !(v.permissions?.[key] === true)
    void creator(
      () => api.reels.update(post.id, { permissions: { [key]: next } }),
      S.updatedDone,
      { _viewer: { ...(post._viewer || {}), permissions: { ...(v.permissions || {}), [key]: next } } } as any,
    )
  }

  const setWhoCanComment = (who: CommentsWho) => {
    if (!post) return
    void creator(
      () => api.reels.update(post.id, { permissions: { comments: who } }),
      S.updatedDone,
      { _viewer: { ...(post._viewer || {}), permissions: { ...(v.permissions || {}), comments: who !== 'OFF' } } } as any,
    )
  }

  /* Into the chat share sheet — reels are posts, so the post short link is
     the reel short link, and the sheet's own recordShare covers the ledger. */
  const sendInMessage = async () => {
    if (!post) return
    try {
      const link = await api.posts.shareLink(post.id)
      const url = link?.shortUrl || link?.canonicalUrl
      if (!url) { toast.error(S.linkFailed); return }
      router.push({
        pathname: '/chat/share',
        params: {
          url,
          kind: 'post',
          recordId: post.id,
          label: post._author?.full ? `Reel by ${post._author.full}` : 'Reel',
        },
      })
    } catch (e) {
      toast.error(errorText(e))
    }
  }

  const submitReport = async (reason: string) => {
    if (!post) return
    setReporting(reason)
    try {
      await fileReelReport(post.id, reason)
      report.close()
      /* The engine learns from the report too; the report itself already reached moderation. */
      reelTelemetry.feedback(post.id, 'report', reason)
      toast.ok(S.reportThanks)
      onDeleted(post.id)
    } catch (e) {
      toast.error(reelErrorText(e, lang, errorText(e)))
    } finally {
      setReporting(null)
    }
  }

  const mute = async () => {
    if (!post) return
    try {
      await api.settings.privacy.muted.mute(post.author)
      toast.ok(fillText(S.muteDone, { handle: handleLabel }))
      if (onRemoveAuthor) onRemoveAuthor(post.author)
      else onFeedback?.('hide_creator')
    } catch (e) { toast.error(errorText(e)) }
  }

  const block = async () => {
    if (!post) return
    setBlocking(true)
    try {
      await api.users.block(post.author)
      confirmBlock.close()
      toast.ok(fillText(S.blockDone, { handle: handleLabel }))
      if (onRemoveAuthor) onRemoveAuthor(post.author)
      else onFeedback?.('hide_creator')
    } catch (e) {
      toast.error(errorText(e))
    } finally {
      setBlocking(false)
    }
  }

  const archive = async () => {
    if (!post) return
    setArchiving(true)
    try {
      await api.reels.setArchived(post.id, true)
      confirmArchive.close()
      toast.ok(S.archivedDone)
      onDeleted(post.id)
    } catch (e: any) {
      toast.error(failText(e))
    } finally {
      setArchiving(false)
    }
  }

  const remove = async () => {
    if (!post) return
    setDeleting(true)
    try {
      try {
        await api.reels.remove(post.id)
      } catch (e: any) {
        /* Already gone (another device, or a double tap) is the outcome the user asked for. */
        if (e?.status !== 404) throw e
      }
      confirmDelete.close()
      /* A reel IS a post, so the feed, the profile grid and the saved lists
         are all holding this row too — the pager's own onDeleted reaches
         none of them. */
      notePostDeleted(post.id)
      onDeleted(post.id)
      toast.ok(S.reelDeleted)
    } catch (e) {
      toast.error(errorText(e))
    } finally {
      setDeleting(false)
    }
  }

  /* ---- the menu: one handler per id (a Record, so a new id without one does not compile) ---- */
  const hasTracks = v.captionTracks.length > 0
  const handlers: Record<MenuId, () => void> = {
    copyLink: () => { if (post) void copyReelLink(post.id, S) },
    sendMessage: () => { void sendInMessage() },
    share: onShare,
    addToStory: shareToStory,
    qr: () => onQr?.(),
    saveToCollection: () => {
      if (onSaveToCollection) onSaveToCollection()
      else if (post) router.push(`/post/${post.id}/save`)
    },
    captions: () => {
      const next = !prefs.captions
      setReelPrefs({ captions: next })
      if (next && !hasTracks) toast.info(S.captionsNone)
      else toast.ok(next ? S.captionsOn : S.captionsOff)
    },
    speed: () => onSpeed?.(),
    quality: () => onQuality?.(),
    pip: () => { void pip() },
    pipAuto: () => { setReelPrefs({ autoPip: !prefs.autoPip }); toast.ok(prefs.autoPip ? S.pipAutoOff : S.pipAutoOn) },
    autoScroll: () => { setReelPrefs({ autoScroll: !prefs.autoScroll }); toast.ok(prefs.autoScroll ? S.autoScrollOff : S.autoScrollOn) },
    /* A translation already loaded (even if hidden) just toggles back — no second request. */
    translate: () => {
      if (!post) return
      if (translation) toggleCaptionTranslation(post.id)
      else void translateCaption(post.id, lang, S)
    },
    showOriginal: () => { if (post) toggleCaptionTranslation(post.id) },
    download: () => { if (post) void downloadReel(post.id, S, lang) },
    remix: () => onRemix?.(),
    why: () => why.open(),
    details: () => onDetails?.(),
    unfollow: onUnfollow,
    notInterested: () => onFeedback?.('not_interested'),
    showFewer: () => onFeedback?.('show_fewer'),
    hideCreator: () => onFeedback?.('hide_creator'),
    muteCreator: () => { void mute() },
    block: () => confirmBlock.open(),
    report: () => (onReport ? onReport() : report.open()),
    insights: () => onInsights?.(),
    editCaption: openEditor,
    whoCanComment: () => whoCanComment.open(),
    allowDownloads: () => togglePermission('download'),
    allowRemix: () => togglePermission('remix'),
    hideLikes: () => {
      if (!post) return
      const hide = v.countsVisible?.likes !== false
      void creator(() => api.reels.update(post.id, { hideLikeCounts: hide }), S.updatedDone)
    },
    pin: () => { if (post) void creator(() => api.reels.setPinned(post.id, true), S.pinnedDone) },
    unpin: () => { if (post) void creator(() => api.reels.setPinned(post.id, false), S.unpinnedDone) },
    archive: () => confirmArchive.open(),
    delete: () => confirmDelete.open(),
  }

  const labels: Record<MenuId, { label: string; icon: IconName }> = {
    copyLink: { label: S.copyLink, icon: 'link' },
    sendMessage: { label: S.sendMessage, icon: 'chat' },
    share: { label: S.share, icon: 'share' },
    addToStory: { label: S.addToStory, icon: 'add' },
    qr: { label: S.qrCode, icon: 'qr' },
    saveToCollection: { label: S.saveToCollection, icon: 'gallery' },
    captions: { label: prefs.captions ? S.captionsOff : S.captionsOn, icon: 'cite' },
    speed: { label: `${S.speed} · ${fillText(S.speedValue, { speed: prefs.speed })}`, icon: 'clock' },
    quality: { label: `${S.quality} · ${prefs.dataSaver ? S.qualityDataSaver : S.qualityAuto}`, icon: 'video' },
    pip: { label: S.pip, icon: 'video' },
    pipAuto: { label: prefs.autoPip ? S.pipAutoOff : S.pipAutoOn, icon: 'video' },
    autoScroll: { label: prefs.autoScroll ? S.autoScrollOff : S.autoScrollOn, icon: 'down' },
    translate: { label: S.translate, icon: 'language' },
    showOriginal: { label: S.showOriginal, icon: 'language' },
    download: { label: S.download, icon: 'download' },
    remix: { label: S.remix, icon: 'video' },
    why: { label: S.why, icon: 'info' },
    details: { label: S.details, icon: 'info' },
    unfollow: { label: fillText(S.unfollowNamed, { handle: handleLabel }), icon: 'personRemove' },
    notInterested: { label: S.notInterested, icon: 'close' },
    showFewer: { label: S.showFewer, icon: 'minus' },
    hideCreator: { label: S.hideCreator, icon: 'eyeOff' },
    muteCreator: { label: fillText(S.muteCreator, { handle: handleLabel }), icon: 'mutedBell' },
    block: { label: fillText(S.block, { handle: handleLabel }), icon: 'block' },
    report: { label: S.report, icon: 'flag' },
    insights: { label: S.insights, icon: 'stats' },
    editCaption: { label: S.editCaption, icon: 'edit' },
    whoCanComment: { label: S.whoCanComment, icon: 'comment' },
    allowDownloads: { label: `${v.permissions?.download === true ? '✓ ' : ''}${S.allowDownloads}`, icon: 'download' },
    allowRemix: { label: `${v.permissions?.remix === true ? '✓ ' : ''}${S.allowRemix}`, icon: 'video' },
    hideLikes: { label: v.countsVisible?.likes === false ? S.showLikeCount : S.hideLikeCount, icon: 'heart' },
    pin: { label: S.pin, icon: 'pin' },
    unpin: { label: S.unpin, icon: 'pin' },
    archive: { label: S.archive, icon: 'archive' },
    delete: { label: S.delete, icon: 'trash' },
  }

  const plan = post
    ? reelMenuPlan({
      isMine,
      signedIn,
      hasBody: !!post.body && !isMine,
      translationShowing: !!translation?.showing,
      isFollowing: !!isFollowing,
      hasFeedback: signedIn,
      canDownload: canDownloadOf(post),
      canRemix: canRemixOf(post),
      pipSupported: pipSupported(),
      held: false,
    })
    : []
  const actions = plan.map(e => ({ ...labels[e.id], destructive: e.destructive, onPress: handlers[e.id] }))

  return (
    <>
      <ActionSheet visible={visible} onClose={onClose} actions={actions} />

      <ActionSheet
        visible={whoCanComment.visible}
        onClose={whoCanComment.close}
        title={S.whoCanComment}
        actions={(['EVERYONE', 'FOLLOWERS', 'OFF'] as const).map(k => ({
          label: k === 'EVERYONE' ? S.commentsEveryone : k === 'FOLLOWERS' ? S.commentsFollowers : S.commentsNoOne,
          onPress: () => setWhoCanComment(k),
        }))}
      />

      <ActionSheet
        visible={report.visible}
        onClose={report.close}
        title={S.reportTitle}
        subtitle={S.reportSubtitle}
        actions={(REPORT_REASONS as string[][]).map(([value, label]) => ({
          label,
          disabled: !!reporting,
          onPress: () => { void submitReport(value) },
        }))}
      />

      {/* The server's own explanation (and the controls that act on it) — not a canned paragraph. */}
      <WhySeeingThisSheet
        visible={why.visible}
        onClose={why.close}
        postId={post?.id ?? null}
        onFeedback={kind => { if (kind === 'SHOW_FEWER') onFeedback?.('show_fewer') }}
      />

      <Sheet visible={editSheet.visible} onClose={editSheet.close} title={S.editCaption} maxHeightRatio={0.7}>
        <View style={{ paddingHorizontal: space.xl, paddingTop: space.sm2, gap: space.md }}>
          <TextInput
            value={caption}
            onChangeText={val => { setCaption(val.slice(0, 2200)); if (blocked) setBlocked(null) }}
            placeholder={S.captionPlaceholder}
            placeholderTextColor={t.colors.textFaint}
            selectionColor={t.colors.cta}
            multiline
            autoFocus
            style={[
              styles.editInput,
              {
                color: t.colors.text,
                backgroundColor: t.colors.surfaceSunken,
                fontSize: t.type.body.fontSize,
                lineHeight: t.type.body.lineHeight,
              },
            ]}
          />
          <Text variant="caption" tone="faint" align={t.isRTL ? 'left' : 'right'}>{caption.length}/2200</Text>
          {blocked ? <Text variant="footnote" tone="danger" align="ui">{blocked}</Text> : null}
          <Button label={S.save} onPress={saveCaption} variant="onDark" size="lg" block loading={saving} />
        </View>
      </Sheet>

      <ConfirmSheet
        visible={confirmBlock.visible}
        onClose={confirmBlock.close}
        title={fillText(S.blockTitle, { handle: handleLabel })}
        message={S.blockMessage}
        confirmLabel={S.blockConfirm}
        destructive
        icon="block"
        loading={blocking}
        onConfirm={block}
      />

      <ConfirmSheet
        visible={confirmArchive.visible}
        onClose={confirmArchive.close}
        title={S.archiveTitle}
        message={S.archiveMessage}
        confirmLabel={S.archiveConfirm}
        icon="archive"
        loading={archiving}
        onConfirm={archive}
      />

      <ConfirmSheet
        visible={confirmDelete.visible}
        onClose={confirmDelete.close}
        title={S.deleteTitle}
        message={S.deleteMessage}
        confirmLabel={S.deleteConfirm}
        destructive
        loading={deleting}
        onConfirm={remove}
      />
    </>
  )
}

const styles = StyleSheet.create({
  /* A field well, so it wears the field setback (10/0) rather than a uniform
     radius — the flat base is what the baseline rule sits on. */
  editInput: {
    minHeight: 120,
    ...setback(shape.field),
    borderCurve: 'continuous',
    padding: space.md2,
    textAlignVertical: 'top',
  },
})
