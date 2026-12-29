/* =========================================================
   Edit post (post-actions BRIEF 4.2 and 5.1).

   ONE screen for every post type; what it offers comes from
   lib/postEdit (editableFields): text, image (1 to 10), video,
   reel, voice note and repost each get exactly the fields the
   brief allows and nothing else.

   READ-ONLY MEDIA. The photos or video are shown full size, in the
   layout the author chose, and can never be replaced, trimmed, added
   to or reordered. Two media edits exist: remove ONE photo (never
   the last: "A post needs at least one photo. Delete the post
   instead.") and change the layout (Columns / Rows / Grid / Slides).
   A video or reel gets a compact layout: a small preview and the
   cover choice.

   PATCH semantics: only CHANGED, allowed fields go on the wire
   (lib/postEdit.buildPatch), with `If-Match: "<version>"` so a post
   that changed on another device answers 409 and is never silently
   overwritten ("This post changed on another device. Reload to
   edit."). A 400 FIELD_NOT_EDITABLE is shown generically.

   Save is off until something changed; leaving with changes asks
   "Discard your changes?"; offline says "No connection. Try again."
   and nothing is queued. Edits are moderated exactly like creates
   (useModeratedSubmit / announceHeld): a refused edit keeps the old
   text and the draft.
   ========================================================= */
import React from 'react'
import { ScrollView, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native'
import { KeyboardStickyView } from 'react-native-keyboard-controller'
import { announceHeld, useModeratedSubmit, useWriteNotices } from '@/features/textmod'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Image } from 'expo-image'
import * as ImagePicker from '@/shared/device/image-picker'
import { api, errorText, fieldErrorMap, isNotFound } from '@/shared/api'
import { useAuth } from '@/shared/session/AuthContext'
import { useAsync } from '@/shared/hooks/useAsync'
import { useCooldown } from '@/shared/hooks/useCooldown'
import { useDiscardGuard } from '@/shared/hooks/useDiscardGuard'
import { useOnline } from '@/shared/hooks/useOnline'
import { useBusy } from '@/shared/update/useBusy'
import { toUploadFile } from '@/shared/platform/files'
import { canEditContent } from '@/shared/lib/roles'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { setback, shape, space } from '@/shared/theme/tokens'
import {
  Avatar, Button, Callout, ConfirmSheet, EmptyState, ErrorState, Header, Icon, ListRow, Screen, Sheet,
  Skeleton, Spinner, Text, Touchable, fireHaptic, toast, useSheetState, type IconName,
} from '@/shared/ui'
import { notePostEdited } from '@/features/feeds/components/postTombstones'
import { isBlocked, isUnderReview, moderationText } from '@/features/moderation/services/moderationLabels'
import { MentionAutocomplete, TagAssistBar } from '@/features/search/components'
import { ComposeMediaPreview } from '@/features/posts/components/ComposeMediaPreview'
import { activeLayoutKey, layoutFromKey, type ComposeLayoutKey } from '@/features/posts/lib/composeLayout'
import { initialChoice, type LayoutMediaItem } from '@/features/media/lib/layoutItems'
import type { PostView } from '@/features/feeds/components/types'
import { usePostText } from '../hooks/usePostText'
import {
  buildPatch, canRemovePhoto, coverUrlFrom, canSave as canSaveDraft, diffDraft, editableFields, editKindOf, failureKey, layoutKeyOf,
  layoutShapeOf, mapEditError, shouldAskDiscard, textEmptied, toWireVisibility,
  type EditDraft, type EditFailure, type Visibility,
} from '../lib/postEdit'

const VISIBILITY: { value: Visibility; label: 'post.audience.public' | 'post.audience.followers' | 'post.audience.onlyMe'; note: 'post.audience.publicNote' | 'post.audience.followersNote' | 'post.audience.onlyMeNote'; icon: IconName }[] = [
  { value: 'PUBLIC', label: 'post.audience.public', note: 'post.audience.publicNote', icon: 'globe' },
  { value: 'FOLLOWERS_ONLY', label: 'post.audience.followers', note: 'post.audience.followersNote', icon: 'people' },
  { value: 'ONLY_ME', label: 'post.audience.onlyMe', note: 'post.audience.onlyMeNote', icon: 'lock' },
]

/* One formatter for the life of the app: `toLocaleString` with an options bag builds a fresh Intl.DateTimeFormat on every call. */
const STAMP = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })

const visualMedia = (p: PostView | null | undefined): LayoutMediaItem[] =>
  ((p?.media || []) as LayoutMediaItem[]).filter(m => (m.type === 'IMAGE' || m.type === 'VIDEO') && !(m as any).withheld)

function draftOf(p: PostView): EditDraft {
  const media = visualMedia(p)
  return {
    text: p.body ?? '',
    location: p.location ?? '',
    visibility: toWireVisibility(p.visibility),
    commentsOff: !!p.commentsOff,
    layout: layoutKeyOf(p.layout, media.length, media[0]),
    coverUrl: null,
  }
}

export default function EditPostScreen() {
  const t = useTheme()
  const c = t.colors
  const { t: tx } = usePostText()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const win = useWindowDimensions()
  const online = useOnline()
  const { id } = useLocalSearchParams<{ id: string }>()
  const { user } = useAuth()

  /* Seed from the canonical row, not from a possibly-stale feed row. */
  const post = useAsync<PostView>(() => api.posts.get(id), { enabled: !!id, deps: [id] })
  const original = post.data
  const kind = editKindOf(original)
  const fields = editableFields(kind)
  const has = (f: (typeof fields)[number]) => fields.includes(f)

  const [draft, setDraft] = React.useState<EditDraft | null>(null)
  const [coverPreview, setCoverPreview] = React.useState<string | null>(null)
  const [coverBusy, setCoverBusy] = React.useState(false)
  const [selection, setSelection] = React.useState({ start: 0, end: 0 })
  const [saving, setSaving] = React.useState(false)
  const [saved, setSaved] = React.useState(false)
  const [failure, setFailure] = React.useState<EditFailure | null>(null)
  const [otherError, setOtherError] = React.useState<any>(null)
  const [blockedCopy, setBlockedCopy] = React.useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({})
  const [cooldown, startCooldown] = useCooldown() as [number, (e: any) => boolean]
  const visSheet = useSheetState()
  const discard = useSheetState()
  const removeFor = useSheetState<number>()
  const [removing, setRemoving] = React.useState(false)

  /* Seed the draft ONCE per load. A later re-read (the photo was removed, or Reload after a conflict) must not wipe
     what the person already typed, so those paths update the draft themselves. */
  const seeded = React.useRef<string | null>(null)
  React.useEffect(() => {
    if (!original || seeded.current === String(original.id)) return
    seeded.current = String(original.id)
    setDraft(draftOf(original))
  }, [original])

  const base = React.useMemo(() => (original ? draftOf(original) : null), [original])
  const media = React.useMemo(() => visualMedia(original), [original])
  const notAuthor = !!original && !canEditContent(user, original)

  const changedFields = draft && base ? diffDraft(kind, base, draft) : []
  const dirty = changedFields.length > 0
  const emptied = !!draft && textEmptied(kind, draft)
  const canSaveNow = !!draft && !!base && canSaveDraft({ kind, original: base, draft, saving, cooldown })

  /* The update prompt waits while there are unsent changes or a save in flight. */
  useBusy('typing', dirty)
  useBusy('upload', saving || removing || coverBusy)

  const leave = () => {
    if (draft && base && shouldAskDiscard({ kind, original: base, draft, saving, saved })) discard.open()
    else router.back()
  }
  useDiscardGuard(dirty && !saved && !saving, discard.open)

  /* Text moderation v2: a CHANGED caption is checked on Save (700 ms, fail open); other changes are not. */
  const mod = useModeratedSubmit({ placement: 'sheet' })
  const notices = useWriteNotices()

  const set = <K extends keyof EditDraft>(k: K, v: EditDraft[K]) => setDraft(d => (d ? { ...d, [k]: v } : d))

  const layoutKey = draft ? (activeLayoutKey(draft.layout as ComposeLayoutKey | null, media.length, media[0])) : null
  const layoutChoice = React.useMemo(() => {
    const { mode, arrangement } = layoutFromKey(layoutKey, media.length)
    return initialChoice(media, { mode, frameMode: original?.layout?.frameMode ?? 'FIRST', arrangement })
  }, [layoutKey, media, original?.layout?.frameMode])

  const resetFailure = () => { setFailure(null); setOtherError(null); setBlockedCopy(null); setFieldErrors({}); notices.clear() }

  const showFailure = (e: any) => {
    fireHaptic('error')
    if (isBlocked(e) || isUnderReview(e)) { setBlockedCopy(moderationText(e)); notices.noteError(e); return }
    const f = mapEditError(e, { online })
    if (f.kind === 'rate') { startCooldown(e); setOtherError(e); return }
    if (f.kind === 'validation') { setFieldErrors(fieldErrorMap(e, { textContent: 'text' }) as Record<string, string>); return }
    if (f.kind === 'gone') { void post.reload(); return }
    /* A cover the server refused: forget it so the person can pick another (retry-friendly), and say so. */
    if (f.kind === 'coverInvalid') { set('coverUrl', null); setCoverPreview(null) }
    setFailure(f)
  }

  const save = async (): Promise<boolean> => {
    if (!canSaveNow || !draft || !base || !original) return false
    if (!online) { setFailure({ kind: 'offline' }); return false }
    setSaving(true)
    resetFailure()
    try {
      const body = buildPatch(kind, base, draft, key => layoutShapeOf(key, media.length))
      const updated: PostView = await api.posts.edit(id, body, { version: original.version })
      /* Held for review: say so, do not tell lists the new caption is live, and do not say "Saved". */
      if (announceHeld(updated)) { setSaved(true); router.back(); return true }
      /* The server does NOT echo POST_UPDATED to the editor, so every list and the post page learn it from here.
         The photos did not change in this save, so `media` is left out of the broadcast. */
      notePostEdited({ ...updated, media: undefined } as any)
      fireHaptic('success')
      toast.ok(tx('post.saved'))
      setSaved(true)
      router.back()
      return true
    } catch (e: any) {
      showFailure(e)
      return false
    } finally {
      setSaving(false)
    }
  }

  const saveChecked = () => {
    if (!changedFields.includes('text') || !draft) { void save(); return }
    void mod.guard({ surface: 'caption', text: draft.text }, save)
  }

  /* ---- remove ONE photo: its own confirmed call, never the last ---- */
  const askRemove = (index: number) => {
    if (!canRemovePhoto(media.length)) { toast.info(tx('post.cantRemoveLast')); return }
    removeFor.open(index)
  }
  const doRemove = async () => {
    const index = removeFor.payload
    const assetId = index != null ? media[index]?.assetId : null
    if (!original || !assetId) { removeFor.close(); return }
    if (!online) { removeFor.close(); setFailure({ kind: 'offline' }); return }
    setRemoving(true)
    try {
      const updated: PostView = await api.posts.removeMedia(id, assetId, { version: original.version })
      post.setData(updated)
      notePostEdited({ id: updated.id, media: updated.media, layout: updated.layout, editedAt: updated.editedAt, version: updated.version } as any)
      const left = visualMedia(updated)
      set('layout', layoutKeyOf(updated.layout, left.length, left[0]))
      removeFor.close()
      toast.ok(tx('post.photoRemoved'))
    } catch (e: any) {
      removeFor.close()
      showFailure(e)
    } finally {
      setRemoving(false)
    }
  }

  /* ---- cover (video, reel): a picture of yours, uploaded, then named in the PATCH ---- */
  const pickCover = async () => {
    if (coverBusy) return
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 })
    if (res.canceled || !res.assets?.[0]) return
    const asset = res.assets[0]
    setCoverBusy(true)
    try {
      const uploaded: any = await api.media.upload(toUploadFile(asset as any), { type: 'IMAGE' })
      const url = coverUrlFrom(uploaded)
      if (!url) throw new Error('no url')
      set('coverUrl', url)
      setCoverPreview(asset.uri)
    } catch {
      toast.error(tx('post.coverFailed'))
    } finally {
      setCoverBusy(false)
    }
  }

  const reload = async () => {
    resetFailure()
    seeded.current = null
    setCoverPreview(null)
    await post.reload()
  }

  /* ---------- states ---------- */

  const title = kind === 'REEL' ? tx('post.editReel') : tx('post.editTitle')

  if (post.loading || !draft) {
    if (post.error && isNotFound(post.error)) {
      return (
        <Screen background="elevated">
          <Header closeButton title={title} />
          <EmptyState icon="search" title={tx('post.unavailable')} actionLabel={tx('post.goBack')} onAction={() => router.back()} />
        </Screen>
      )
    }
    if (post.error) {
      return (
        <Screen background="elevated">
          <Header closeButton title={title} />
          <ErrorState error={post.error} onRetry={() => { void post.reload() }} />
        </Screen>
      )
    }
    return (
      <Screen background="elevated">
        <Header closeButton title={title} />
        <View style={styles.skeleton}>
          <View style={styles.skelRow}>
            <Skeleton circle width={36} height={36} />
            <Skeleton width="40%" height={12} />
          </View>
          <Skeleton width="92%" height={13} style={{ marginTop: space.lg2 }} />
          <Skeleton width="78%" height={13} style={{ marginTop: space.sm2 }} />
          <Skeleton width="55%" height={13} style={{ marginTop: space.sm2 }} />
        </View>
      </Screen>
    )
  }

  if (post.error && isNotFound(post.error)) {
    return (
      <Screen background="elevated">
        <Header closeButton title={title} />
        <EmptyState icon="search" title={tx('post.unavailable')} actionLabel={tx('post.goBack')} onAction={() => router.back()} />
      </Screen>
    )
  }

  if (!original) {
    return (
      <Screen background="elevated">
        <Header closeButton title={title} />
        <ErrorState error={post.error} onRetry={() => { void post.reload() }} />
      </Screen>
    )
  }

  if (notAuthor) {
    /* The entry points already gate on ownership; this is the belt for the deep link that slipped through. */
    return (
      <Screen background="elevated">
        <Header closeButton title={title} />
        <EmptyState icon="lock" title={tx('post.cantEditTitle')} message={tx('post.cantEditBody')} actionLabel={tx('post.goBack')} onAction={() => router.back()} />
      </Screen>
    )
  }

  const posted = original.createdAt ? STAMP.format(new Date(original.createdAt)) : ''
  const compact = kind === 'VIDEO' || kind === 'REEL'
  const previewWidth = Math.min(win.width, 640) - space.lg * 2
  const photos = kind === 'IMAGE' ? media : []
  const vis = VISIBILITY.find(v => v.value === draft.visibility)!
  const failText = failure ? (failureKey(failure) ? tx(failureKey(failure)!) : '') : ''

  return (
    <Screen background="elevated">
      <Header
        titleNode={
          <View style={styles.headerRow}>
            <Touchable onPress={leave} feedback="dim" noAutoHitSlop accessibilityLabel={tx('post.cancel')} style={styles.headerBtn}>
              <Text variant="callout" tone="accent">{tx('post.cancel')}</Text>
            </Touchable>
            <View style={styles.headerTitle}>
              <Text variant="headline" align="center" accessibilityRole="header">{title}</Text>
            </View>
            <Touchable
              onPress={saveChecked}
              disabled={!canSaveNow || mod.locked}
              feedback="scale"
              haptic="light"
              accessibilityLabel={saving ? tx('post.saving') : tx('post.save')}
              accessibilityState={{ disabled: !canSaveNow || mod.locked, busy: saving }}
              style={[styles.savePlate, { backgroundColor: canSaveNow ? c.accent : c.surfaceSunken }]}
            >
              {saving ? (
                <Spinner color={c.textOnAccent} />
              ) : (
                <Text variant="subhead" weight="700" color={canSaveNow ? c.textOnAccent : c.textFaint}>
                  {cooldown > 0 ? tx('post.wait', { seconds: cooldown }) : tx('post.save')}
                </Text>
              )}
            </Touchable>
          </View>
        }
      />

      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        {blockedCopy ? <Callout tone="danger" style={styles.banner}>{blockedCopy}</Callout> : null}
        {notices.node}
        {failure ? (
          <Callout tone="danger" style={styles.banner}>
            <Text variant="callout" align="ui">{failText}</Text>
            {failure.kind === 'conflict' ? (
              <View style={styles.reload}>
                <Button label={tx('post.reload')} onPress={() => { void reload() }} variant="secondary" size="sm" />
              </View>
            ) : null}
          </Callout>
        ) : null}
        {otherError ? <Callout tone="danger" style={styles.banner}>{errorText(otherError)}</Callout> : null}

        <View style={styles.authorStrip}>
          <Avatar uri={original._author?.profileImage} name={original._author?.full} seed={original.author} size={36} />
          <Text variant="subhead" weight="600" numberOfLines={1} style={styles.flex}>{original._author?.full}</Text>
          {has('visibility') ? (
            <Touchable
              onPress={visSheet.open}
              feedback="scale"
              accessibilityLabel={`${tx('post.field.audience')}: ${tx(vis.label)}`}
              style={[styles.visChip, { backgroundColor: c.surfaceSunken }]}
            >
              <Icon name={vis.icon} size={13} color={c.textSecondary} />
              <Text variant="footnote" tone="secondary">{tx(vis.label)}</Text>
              <Icon name="down" size={12} color={c.textFaint} />
            </Touchable>
          ) : null}
        </View>

        {draft.visibility === 'ONLY_ME' && base?.visibility === 'PUBLIC' ? (
          <Text variant="footnote" tone="warning" align="ui" style={styles.caution}>{tx('post.audience.caution')}</Text>
        ) : null}

        {has('text') ? (
          <>
            <TextInput
              value={draft.text}
              onChangeText={v => { set('text', v); if (blockedCopy) setBlockedCopy(null) }}
              onSelectionChange={e => setSelection(e.nativeEvent.selection)}
              multiline
              allowFontScaling={false}
              editable={!saving}
              accessibilityLabel={tx('post.field.caption')}
              placeholder={tx('post.field.captionHint')}
              placeholderTextColor={c.textFaint}
              style={[styles.editor, compact ? styles.editorCompact : null, { color: c.text, writingDirection: t.isRTL ? 'rtl' : 'ltr' }]}
            />
            <MentionAutocomplete value={draft.text} onChange={v => set('text', v)} selection={selection} anchor="below" disabled={saving} />
            {fieldErrors.text ? <Text variant="footnote" tone="danger" align="ui" style={styles.gutter}>{fieldErrors.text}</Text> : null}
            {emptied ? <Text variant="footnote" tone="danger" align="ui" style={styles.gutter}>{tx('post.emptyText')}</Text> : null}
            <Text variant="caption" tone="faint" align="ui" style={styles.gutter}>{tx('post.tagsNote')}</Text>
            <View style={styles.gutter}><TagAssistBar text={draft.text} onChange={v => set('text', v)} /></View>
          </>
        ) : null}

        {/* The media: read-only, full size, in the layout the author chose. Several photos get the layout picker. */}
        {media.length && (kind === 'IMAGE' || compact) ? (
          <ComposeMediaPreview
            media={media}
            choice={layoutChoice}
            layoutKey={has('layout') ? layoutKey : null}
            onLayoutKey={k => set('layout', k)}
            width={previewWidth}
            viewportHeight={compact ? Math.min(win.height * 0.4, 320) : win.height}
            publishing={saving}
            recyclingKey={`edit-${original.id}`}
          />
        ) : null}
        {media.length && kind !== 'TEXT' ? (
          <Text variant="caption" tone="faint" align="ui" style={styles.gutter}>{tx('post.mediaLocked')}</Text>
        ) : null}

        {/* Remove one photo. The last one stays: the message points at deleting the post. */}
        {photos.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tray}>
            {photos.map((m, i) => (
              <View key={`${m.assetId ?? m.url}:${i}`} style={[styles.tile, { backgroundColor: c.surfaceSunken }]}>
                {m.url ? <Image source={{ uri: m.url }} style={StyleSheet.absoluteFill} contentFit="cover" transition={120} /> : null}
                {m.assetId ? (
                  <Touchable
                    onPress={() => askRemove(i)}
                    feedback="scale"
                    accessibilityLabel={tx('post.removeImage')}
                    style={[styles.tileX, { backgroundColor: c.overlayChip }]}
                  >
                    <Icon name="close" size={15} color={c.overlayText} />
                  </Touchable>
                ) : null}
              </View>
            ))}
          </ScrollView>
        ) : null}
        {kind === 'IMAGE' ? (
          <ListRow title={tx('post.photos')} icon="gallery" accessory={{ kind: 'value', text: '', chevron: true }} onPress={() => router.push(`/post/${id}/edit/media`)} />
        ) : null}

        {has('location') ? (
          <View style={[styles.locationRow, { backgroundColor: c.surfaceSunken, borderRadius: t.radius.sm }]}>
            <Icon name="location" size={16} color={c.textMuted} />
            <TextInput
              value={draft.location}
              onChangeText={v => set('location', v)}
              placeholder={tx('post.field.locationHint')}
              accessibilityLabel={tx('post.field.location')}
              placeholderTextColor={c.textFaint}
              allowFontScaling={false}
              editable={!saving}
              style={[styles.locationInput, { color: c.text, fontSize: t.type.callout.fontSize }]}
            />
            {draft.location ? (
              <Touchable onPress={() => set('location', '')} feedback="dim" hitSlop={8} accessibilityLabel={tx('post.field.clearLocation')}>
                <Icon name="close" size={15} color={c.textMuted} />
              </Touchable>
            ) : null}
          </View>
        ) : null}

        {has('commentsOff') ? (
          <ListRow
            title={tx('post.field.commentsOn')}
            icon="comment"
            accessory={{ kind: 'switch', value: !draft.commentsOff, onValueChange: on => set('commentsOff', !on), disabled: saving }}
          />
        ) : null}

        {has('coverUrl') ? (
          <ListRow
            title={tx('post.field.cover')}
            subtitle={tx('post.field.coverChange')}
            icon="image"
            accessory={coverBusy ? { kind: 'custom', node: <Spinner /> } : coverPreview ? { kind: 'custom', node: <Image source={{ uri: coverPreview }} style={styles.cover} contentFit="cover" /> } : { kind: 'value', text: '', chevron: true }}
            onPress={() => { void pickCover() }}
            disabled={coverBusy || saving}
          />
        ) : null}

        <Text variant="caption" tone="faint" align="ui" style={styles.footer}>
          {tx('post.posted', { when: posted })}
        </Text>
      </ScrollView>

      <KeyboardStickyView offset={{ closed: 0, opened: 0 }}>
        <View style={{ height: insets.bottom }} />
      </KeyboardStickyView>

      <Sheet visible={visSheet.visible} onClose={visSheet.close} title={tx('post.field.audienceTitle')}>
        <View style={{ paddingBottom: space.sm }}>
          {VISIBILITY.map(opt => (
            <Touchable
              key={opt.value}
              onPress={() => { set('visibility', opt.value); visSheet.close() }}
              feedback="tint"
              noAutoHitSlop
              accessibilityRole="radio"
              accessibilityState={{ selected: draft.visibility === opt.value }}
              style={styles.visRow}
            >
              <Icon name={opt.icon} size={20} color={draft.visibility === opt.value ? c.accent : c.textSecondary} />
              <View style={styles.flex}>
                <Text variant="bodyStrong">{tx(opt.label)}</Text>
                <Text variant="footnote" tone="muted" style={{ marginTop: space.xxs }}>{tx(opt.note)}</Text>
              </View>
              {draft.visibility === opt.value ? <Icon name="checkCircle" size={20} color={c.accentInk} filled /> : null}
            </Touchable>
          ))}
        </View>
      </Sheet>

      <ConfirmSheet
        visible={discard.visible}
        onClose={discard.close}
        title={tx('post.discardTitle')}
        confirmLabel={tx('post.discard')}
        cancelLabel={tx('post.keepEditing')}
        destructive
        initialFocus="cancel"
        onConfirm={() => { discard.close(); setSaved(true); router.back() }}
      />

      <ConfirmSheet
        visible={removeFor.visible}
        onClose={removeFor.close}
        title={tx('post.removeImageConfirm')}
        confirmLabel={tx('post.removeImage')}
        cancelLabel={tx('post.cancel')}
        destructive
        initialFocus="cancel"
        loading={removing}
        onConfirm={() => { void doRemove() }}
      />
      {mod.node}
    </Screen>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gutter: { paddingHorizontal: space.lg, paddingTop: space.xs2 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  headerBtn: { minHeight: 48, justifyContent: 'center', paddingHorizontal: space.xs },
  headerTitle: { flex: 1, alignItems: 'center' },
  /* A sm-button setback, not a pill (DON'T #9). 48 dp tall hit area through the Touchable's own slop. */
  savePlate: {
    ...setback(shape.buttonSm),
    borderCurve: 'continuous',
    height: 36, minWidth: 68, paddingHorizontal: space.lg, alignItems: 'center', justifyContent: 'center',
  },
  body: { paddingBottom: space.xxxl },
  banner: { margin: space.lg, marginBottom: space.xs },
  reload: { marginTop: space.sm2, alignItems: 'flex-start' },
  authorStrip: { flexDirection: 'row', alignItems: 'center', gap: space.sm2, paddingHorizontal: space.lg, paddingTop: space.md2 },
  /* The audience marker is a CHIP (setback 8/3), never a pill. */
  visChip: {
    ...setback(shape.chip),
    borderCurve: 'continuous',
    flexDirection: 'row', alignItems: 'center', gap: space.xs2, minHeight: 36, paddingHorizontal: space.sm2,
  },
  caution: { paddingHorizontal: space.lg, paddingTop: space.sm },
  editor: { minHeight: 120, paddingHorizontal: space.lg, paddingTop: space.md2, fontSize: 17, lineHeight: 24 },
  editorCompact: { minHeight: 90 },
  tray: { paddingHorizontal: space.lg, paddingTop: space.md2, gap: space.sm },
  tile: { width: 84, height: 84, overflow: 'hidden' },
  tileX: { position: 'absolute', top: 2, end: 2, width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  field: { paddingHorizontal: space.lg, paddingTop: space.lg },
  label: { marginBottom: space.xs },
  locationRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginHorizontal: space.lg, marginTop: space.lg, paddingHorizontal: space.md, minHeight: 48 },
  locationInput: { flex: 1 },
  cover: { width: 40, height: 40 },
  footer: { paddingHorizontal: space.lg, paddingTop: space.lg2 },
  visRow: { flexDirection: 'row', alignItems: 'center', gap: space.md2, paddingHorizontal: space.xl, paddingVertical: space.md2, minHeight: 56 },
  skeleton: { padding: space.lg },
  skelRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
})
