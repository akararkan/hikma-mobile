/* =========================================================
   Edit profile — the display layer.

   `updateProfile` is a partial write: an omitted or null key
   means "keep the current value", so only DIRTY fields go on
   the wire. Sending the whole form back would look identical
   until two devices edit different fields, at which point the
   second save silently reverts the first.

   The two image endpoints are NOT part of Save. They write
   immediately and return the whole UserResponse, which goes
   straight into setUser so the tab bar avatar, the drawer and
   every list row update in one pass.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller'
import { Image } from 'expo-image'
import * as ImagePicker from '@/shared/device/image-picker'
import { useFocusEffect, useRouter } from 'expo-router'
import { adapters, api, assetUrl, codeOf, errorText, fieldErrorMap, isNetworkError } from '@/shared/api'
import { isBlocked, moderationText } from '@/features/moderation/services/moderationLabels'
import { mt, useModeratedSubmit, useWriteNotices } from '@/features/textmod'
import { publishQueue } from '@/features/create'
import { useAsync } from '@/shared/hooks/useAsync'
import { useDiscardGuard } from '@/shared/hooks/useDiscardGuard'
import { toUploadFile } from '@/shared/platform/files'
import { compressToTier } from '@/features/media/services/mediaTier'
import { MediaReviewNotice } from '@/features/media/components/MediaReviewNotice'
import { assetIdFromUrl } from '@/features/media/services/mediaModeration'
import { useAuth } from '@/shared/session/AuthContext'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { setback, shape, space } from '@/shared/theme/tokens'
import {
  ActionSheet, Avatar, Callout, ConfirmSheet, Divider, ErrorState, Field, GroupLabel,
  Header, Icon, ListRow, RowGroup, Screen, Skeleton, Spinner, Text, Touchable,
  fireHaptic, toast, useSheetState,
} from '@/shared/ui'

type Form = {
  displayName: string
  profileBio: string
  contentLanguage: string
  isForHire: boolean
  isProfileLocked: boolean
}

const LANGUAGES: [string, string][] = [['EN', 'English'], ['AR', 'العربية'], ['CKB', 'کوردی']]

function formOf(me: any): Form {
  return {
    displayName: me?.displayName || me?.full || '',
    profileBio: me?.bio || '',
    contentLanguage: me?.contentLanguage || '',
    isForHire: !!me?.isForHire,
    isProfileLocked: !!me?.profileLocked,
  }
}

export default function EditProfileScreen() {
  const t = useTheme()
  const router = useRouter()
  const { setUser } = useAuth()

  const me = useAsync<any>(() => api.users.meProfile(), {})

  const [form, setForm] = React.useState<Form>(() => formOf(null))
  const [base, setBase] = React.useState<Form>(() => formOf(null))
  const [errors, setErrors] = React.useState<Record<string, string>>({})
  const [formError, setFormError] = React.useState<any>(null)
  const [saving, setSaving] = React.useState(false)
  const [busyImage, setBusyImage] = React.useState<'avatar' | 'cover' | null>(null)
  const [lockNoted, setLockNoted] = React.useState(false)

  const avatarSheet = useSheetState()
  const coverSheet = useSheetState()
  const langSheet = useSheetState()
  const discard = useSheetState()

  /* Re-read on focus: the sub-editors write through their own endpoints, so
     coming back from one with a stale copy here is how a Save reverts it. */
  useFocusEffect(React.useCallback(() => { void me.refresh() }, []))   // eslint-disable-line react-hooks/exhaustive-deps

  React.useEffect(() => {
    if (!me.data) return
    const next = formOf(me.data)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- derives local state from [me.data]; the update must follow that change, so it runs in the effect
    setBase(next)
    setForm(prev => (dirtyOf(prev, base).length ? prev : next))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me.data])

  const dirtyKeys = dirtyOf(form, base)
  const dirty = dirtyKeys.length > 0

  const set = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm(f => ({ ...f, [key]: value }))
    setErrors(e => ({ ...e, [key]: '' }))
    setFormError(null)
  }

  /* ---- images ---- */

  const pickImage = async (kind: 'avatar' | 'cover', from: 'camera' | 'library') => {
    const perm = from === 'camera'
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync()
    if (!perm.granted) { toast.warn('Nibras needs permission to use your photos.'); return }

    const opts: ImagePicker.ImagePickerOptions = {
      mediaTypes: 'images',
      allowsEditing: true,
      aspect: kind === 'avatar' ? [1, 1] : [16, 9],
      quality: 0.9,
    }
    const res = from === 'camera'
      ? await ImagePicker.launchCameraAsync(opts)
      : await ImagePicker.launchImageLibraryAsync(opts)
    const asset = res.canceled ? null : res.assets?.[0]
    if (!asset) return

    setBusyImage(kind)
    try {
      /* `quality` re-encodes but never resizes, and the crop box does not
         either — a 12MP camera photo cropped square is still 3000px. This is
         the one image every feed row, comment row and chat row fetches, so it
         gets the tightest tier unconditionally: 1080 is still 8x the pixels a
         40pt avatar can show. */
      const ready = await compressToTier(asset, 'DATA_SAVER')
      /* The same upload, MIRRORED on the Create tracker (job kinds AVATAR / COVER): progress, Retry and Cancel live
         there, and this screen still gets the result back. The side effects stay inside the closure so a Retry from
         the tracker finishes the job the same way. */
      await publishQueue.runTracked({
        kind: kind === 'avatar' ? 'AVATAR' : 'COVER',
        label: kind === 'avatar' ? 'Profile photo' : 'Cover photo',
        thumbUri: (ready as { uri?: string }).uri ?? null,
        bytesTotal: Number((ready as { fileSize?: number }).fileSize ?? 0) || undefined,
        run: async ({ onProgress }) => {
          const raw = kind === 'avatar'
            ? await api.users.uploadAvatar(toUploadFile(ready, 'avatar.jpg'))
            : await api.users.uploadCover(toUploadFile(ready, 'cover.jpg'))
          onProgress(1)
          const view = adapters.meFrom(raw)
          setUser(view)
          me.setData(view)
          fireHaptic('success')
        },
      })
    } catch (e: any) {
      fireHaptic('error')
      toast.error(errorText(e))
    } finally {
      setBusyImage(null)
    }
  }

  const removeImage = async (kind: 'avatar' | 'cover') => {
    setBusyImage(kind)
    try {
      const raw = kind === 'avatar' ? await api.users.removeAvatar() : await api.users.removeCover()
      const view = adapters.meFrom(raw)
      setUser(view)
      me.setData(view)
    } catch (e: any) {
      toast.error(errorText(e))
    } finally {
      setBusyImage(null)
    }
  }

  /* ---- save ---- */

  /* Text moderation v2: a changed bio and a changed name are checked on Save (700 ms, fail open), nudge once. */
  const mod = useModeratedSubmit({ placement: 'sheet' })
  const notices = useWriteNotices()

  const save = async (): Promise<boolean> => {
    if (saving) return false
    if (!dirty) { router.back(); return true }

    setSaving(true)
    setErrors({})
    setFormError(null)
    notices.clear()
    try {
      const body: Record<string, any> = {}
      for (const key of dirtyKeys) body[key] = form[key]
      /* updateProfile already returns a view user; the raw-to-view mapping
         only belongs on the two upload endpoints, which answer with the
         unmapped UserResponse. */
      const view = await api.users.updateProfile(body)
      setUser(view)
      setBase(formOf(view))
      fireHaptic('success')
      /* HELD (text moderation v2): the new text is being checked, the old one keeps serving. Say so, once. */
      toast.ok((view as any)?.held ? mt('en', 'mod.hold') : 'Profile updated')
      router.back()
      return true
    } catch (e: any) {
      setSaving(false)
      fireHaptic('error')
      if (codeOf(e) === 'VALIDATION_FAILED') {
        setErrors(fieldErrorMap(e) as Record<string, string>)
      } else {
        notices.noteError(e)
        setFormError(e)
      }
      return false
    }
  }

  const saveChecked = () => {
    if (mod.locked) return   // a check or the nudge is already open
    if (!dirty || saving) { void save(); return }
    const inputs = []
    if (dirtyKeys.includes('displayName')) inputs.push({ surface: 'display_name' as const, text: String(form.displayName ?? '') })
    if (dirtyKeys.includes('profileBio')) inputs.push({ surface: 'bio' as const, text: String(form.profileBio ?? '') })
    void mod.guard(inputs, save)
  }

  const leave = () => { if (dirty) discard.open(); else router.back() }

  /* Hardware back runs the same guard as Cancel. */
  useDiscardGuard(dirty, discard.open)

  /* ---- render ---- */

  if (me.loading && !me.data) {
    return (
      <Screen background="sunken">
        <Header back title="Edit profile" />
        <View style={{ gap: space.md, padding: t.layout.screenPadding }}>
          <Skeleton height={140} radius={t.radius.md} />
          <Skeleton height={190} radius={t.radius.md} />
          <Skeleton height={230} radius={t.radius.md} />
        </View>
      </Screen>
    )
  }

  if (me.error && !me.data) {
    return (
      <Screen background="sunken">
        <Header back title="Edit profile" />
        <ErrorState
          error={me.error}
          onRetry={me.reload}
          title={codeOf(me.error) === 'USERPROFILE_NOT_FOUND' ? 'Your profile could not be loaded' : undefined}
        />
      </Screen>
    )
  }

  const user = me.data
  const cover = user?.coverImage ? assetUrl(user.coverImage) : null

  return (
    <Screen background="sunken">
      <Header
        back={leave}
        title="Edit profile"
        actions={[{
          icon: 'check',
          onPress: saveChecked,
          label: 'Save changes',
          tone: dirty ? 'accent' : 'default',
        }]}
      />

      <KeyboardAwareScrollView
        contentContainerStyle={{ paddingBottom: 48 }}
        bottomOffset={24}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* ---- images ---- */}
        <View>
          <Touchable onPress={() => coverSheet.open()} feedback="dim" noAutoHitSlop>
            <View style={[styles.cover, { backgroundColor: t.colors.surfaceSunken }]}>
              {cover ? (
                <Image source={{ uri: cover }} style={StyleSheet.absoluteFill} contentFit="cover" transition={160} />
              ) : null}
              <View style={[styles.coverBadge, { backgroundColor: t.colors.overlayChip }]}>
                <Icon name="camera" size={14} color={t.colors.overlayText} />
                <Text variant="caption" color={t.colors.overlayText}>{cover ? 'Change cover' : 'Add cover'}</Text>
              </View>
              {busyImage === 'cover' ? <View style={styles.imageBusy}><Spinner /></View> : null}
            </View>
          </Touchable>

          <View style={[styles.avatarRow, { paddingHorizontal: t.layout.screenPadding }]}>
            <Touchable onPress={() => avatarSheet.open()} feedback="scale" noAutoHitSlop accessibilityRole="button" accessibilityLabel="Change profile photo">
              <View style={[styles.avatarRing, { backgroundColor: t.colors.bgSunken }]}>
                <Avatar uri={user?.profileImage} name={user?.full} seed={user?.id} size={84} />
                <View style={[styles.cameraFab, { backgroundColor: t.colors.accent, borderColor: t.colors.bgSunken }]}>
                  <Icon name="camera" size={14} color={t.colors.textOnAccent} />
                </View>
                {busyImage === 'avatar' ? <View style={styles.imageBusy}><Spinner /></View> : null}
              </View>
            </Touchable>
          </View>

          {/* The quarantine workflow keeps a new photo private until it is approved: say so, and let the owner ask for
              another look when it was restricted. Renders nothing for a file that is already public. */}
          {assetIdFromUrl(user?.profileImage) || assetIdFromUrl(user?.coverImage) ? (
            <View style={{ paddingHorizontal: t.layout.screenPadding, paddingTop: space.sm, gap: space.sm }}>
              {assetIdFromUrl(user?.profileImage) ? <MediaReviewNotice assetId={assetIdFromUrl(user?.profileImage) as string} /> : null}
              {assetIdFromUrl(user?.coverImage) ? <MediaReviewNotice assetId={assetIdFromUrl(user?.coverImage) as string} /> : null}
            </View>
          ) : null}
        </View>

        {formError ? (
          <View style={{ paddingHorizontal: t.layout.screenPadding, paddingTop: space.md }}>
            <Callout tone="danger">{isBlocked(formError) ? moderationText(formError) : errorText(formError)}</Callout>
            {notices.node}
          </View>
        ) : null}
        {isNetworkError(me.error) ? (
          <View style={{ paddingHorizontal: t.layout.screenPadding, paddingTop: space.md }}>
            <Callout tone="warning" icon="offline">You are offline — changes cannot be saved until you reconnect.</Callout>
          </View>
        ) : null}

        {/* ---- basics ---- */}
        <GroupLabel>Basics</GroupLabel>
        <FormCard>
          <Field
            label="Display name"
            value={form.displayName}
            onChangeText={v => set('displayName', v)}
            error={errors.displayName || null}
            maxLength={120}
            editable={!saving}
          />
          <Field
            label="Bio"
            value={form.profileBio}
            onChangeText={v => set('profileBio', v)}
            error={errors.profileBio || null}
            placeholder="Tell people what you study or teach."
            multiline
            minHeight={120}
            editable={!saving}
          />
        </FormCard>

        {/* ---- links and contacts (owner, 2026-12-26: a profile is a name, a bio, and links and contacts; no madhhab,
             specializations, topics, titles or institution) ---- */}
        <GroupLabel>Links and contacts</GroupLabel>
        <RowGroup inset={0}>
          <ListRow
            icon="link"
            title="Links and contacts"
            subtitle="Your website, social profiles and how people can reach you."
            accessory={{
              kind: 'value',
              text: summarise([
                user?.links?.length ? `${user.links.length} link${user.links.length === 1 ? '' : 's'}` : '',
                user?.contacts?.length ? `${user.contacts.length} contact${user.contacts.length === 1 ? '' : 's'}` : '',
              ]),
            }}
            onPress={() => router.push('/profile/edit/links')}
          />
        </RowGroup>

        {/* ---- preferences ---- */}
        <GroupLabel>Preferences</GroupLabel>
        <RowGroup inset={0}>
          <ListRow
            title="Content language"
            accessory={{ kind: 'value', text: LANGUAGES.find(l => l[0] === form.contentLanguage)?.[1] || 'Not set' }}
            onPress={langSheet.open}
            subtitle={errors.contentLanguage || undefined}
          />
          <ListRow
            title="Open to work"
            subtitle="Shows an availability mark on your profile."
            accessory={{ kind: 'switch', value: form.isForHire, onValueChange: v => set('isForHire', v), disabled: saving }}
          />
          <ListRow
            title="Lock profile"
            description="While your profile is locked, new people cannot follow you."
            accessory={{
              kind: 'switch',
              value: form.isProfileLocked,
              onValueChange: v => { set('isProfileLocked', v); if (v && !lockNoted) setLockNoted(true) },
              disabled: saving,
            }}
          />
        </RowGroup>
        {lockNoted && form.isProfileLocked ? (
          <View style={{ paddingHorizontal: t.layout.screenPadding, paddingTop: space.sm }}>
            <Callout tone="info">Everyone who already follows you keeps following you.</Callout>
          </View>
        ) : null}

        {/* ---- sub-editors ---- */}
        <GroupLabel>More</GroupLabel>
        <RowGroup inset={0}>
          <ListRow
            title="Name and username"
            accessory={{ kind: 'value', text: `@${user?.handle || ''}` }}
            onPress={() => router.push('/profile/edit/identity')}
          />
        </RowGroup>

        {saving ? <Spinner label="Saving…" /> : null}
      </KeyboardAwareScrollView>

      <ActionSheet
        visible={avatarSheet.visible}
        onClose={avatarSheet.close}
        title="Profile photo"
        actions={[
          { label: 'Take photo', icon: 'camera', onPress: () => void pickImage('avatar', 'camera') },
          { label: 'Choose from library', icon: 'gallery', onPress: () => void pickImage('avatar', 'library') },
          { label: 'Remove photo', icon: 'trash', destructive: true, hidden: !user?.profileImage, onPress: () => void removeImage('avatar') },
        ]}
      />

      <ActionSheet
        visible={coverSheet.visible}
        onClose={coverSheet.close}
        title="Cover image"
        actions={[
          { label: 'Take photo', icon: 'camera', onPress: () => void pickImage('cover', 'camera') },
          { label: 'Choose from library', icon: 'gallery', onPress: () => void pickImage('cover', 'library') },
          { label: 'Remove cover', icon: 'trash', destructive: true, hidden: !cover, onPress: () => void removeImage('cover') },
        ]}
      />

      <ActionSheet
        visible={langSheet.visible}
        onClose={langSheet.close}
        title="Content language"
        subtitle="The language your posts are written in."
        actions={LANGUAGES.map(([value, label]) => ({
          label,
          icon: form.contentLanguage === value ? ('check' as const) : undefined,
          onPress: () => set('contentLanguage', value),
        }))}
      />

      <ConfirmSheet
        visible={discard.visible}
        onClose={discard.close}
        title="Discard changes?"
        message="Your edits are not saved."
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        destructive
        onConfirm={() => { discard.close(); router.back() }}
      />
      {mod.node}
    </Screen>
  )
}

function FormCard({ children }: { children: React.ReactNode }) {
  const t = useTheme()
  const items = React.Children.toArray(children).filter(Boolean)
  return (
    <View
      style={{
        marginHorizontal: t.layout.screenPadding,
        backgroundColor: t.colors.surface,
        borderRadius: t.radius.md,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: t.colors.borderFaint,
        overflow: 'hidden',
      }}
    >
      {items.map((child, i) => (
        <View key={i}>
          {i > 0 ? <Divider /> : null}
          <View style={{ padding: space.md2 }}>{child}</View>
        </View>
      ))}
    </View>
  )
}

function dirtyOf(form: Form, base: Form): (keyof Form)[] {
  return (Object.keys(form) as (keyof Form)[]).filter(k => form[k] !== base[k])
}

function summarise(parts: string[]): string {
  const kept = parts.filter(Boolean)
  return kept.length ? kept.join(' · ') : 'None'
}

const styles = StyleSheet.create({
  cover: { height: 140, overflow: 'hidden' },
  /* "Change cover" carries a label, so it is a chip plate (setback 8/3) on the
     overlayChip fill — not a pill. Chrome on media is a solid plate with
     overlayText ink, never blur (DESIGN.md §6, §8.9). */
  coverBadge: {
    position: 'absolute', bottom: 10, end: 12,
    flexDirection: 'row', alignItems: 'center', gap: space.xs2,
    paddingHorizontal: space.sm2, paddingVertical: space.xs2,
    ...setback(shape.chip), borderCurve: 'continuous',
  },
  imageBusy: { position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, alignItems: 'center', justifyContent: 'center' },
  avatarRow: { marginTop: -42, marginBottom: space.xs2 },
  /* Round on purpose: this is the ring around an 84pt avatar, and faces are
     the one round thing in the language. */
  avatarRing: { padding: space.xs, borderRadius: 46, alignSelf: 'flex-start' },
  cameraFab: {
    position: 'absolute', bottom: 2, end: 2,
    width: 28, height: 28, borderRadius: 14, borderWidth: 2,
    alignItems: 'center', justifyContent: 'center',
  },
})
