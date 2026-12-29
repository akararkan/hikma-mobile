/* =========================================================
   Step 8 of 11: add a photo.

   The upload is the SAME code path as the profile editor and the
   old first-run screen: compress to the data-saver tier, then
   `api.users.uploadAvatar` (one place that can be wrong). A FormData
   part is { uri, name, type }, built by toUploadFile. The picture is
   optional: "Not now" goes on.
   ========================================================= */
import React from 'react'
import { Linking, StyleSheet, View } from 'react-native'
import { Image } from 'expo-image'
import * as ImagePicker from '@/shared/device/image-picker'
import { adapters, api, assetUrl, errorText } from '@/shared/api'
import { toUploadFile } from '@/shared/platform/files'
import { compressToTier } from '@/features/media/services/mediaTier'
import { useAuth } from '@/shared/session/AuthContext'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { ActionSheet, Avatar, Button, Icon, Spinner, Touchable, fireHaptic, toast, useSheetState } from '@/shared/ui'
import { Notice } from '../components/Notice'
import { StepLayout } from '../components/StepLayout'
import { useOnboardingAdvance } from '../hooks/useOnboardingAdvance'
import { useOnboardingText } from '../lib/useOnboardingText'
import { useBackLock } from '../state/chrome'

export default function AvatarScreen() {
  const t = useTheme()
  const { t: tr } = useOnboardingText()
  const adv = useOnboardingAdvance('avatar')
  const { user, setUser } = useAuth()
  const sheet = useSheetState()
  const [preview, setPreview] = React.useState<string | null>(null)
  const [uploading, setUploading] = React.useState(false)
  const [denied, setDenied] = React.useState(false)
  useBackLock(uploading)

  const uri = preview ?? (user?.profileImage ? assetUrl(user.profileImage) : null)

  const upload = async (asset: ImagePicker.ImagePickerAsset) => {
    setPreview(asset.uri)              // optimistic; rolled back on failure
    setUploading(true)
    try {
      const ready = await compressToTier(asset, 'DATA_SAVER')
      const raw = await api.users.uploadAvatar(toUploadFile(ready, 'avatar.jpg'))
      setUser(adapters.meFrom(raw))
      setPreview(null)
      fireHaptic('success')
    } catch (e: unknown) {
      setPreview(null)
      fireHaptic('error')
      toast.error(errorText(e))
    } finally {
      setUploading(false)
    }
  }

  const pick = async (from: 'camera' | 'library') => {
    const perm = from === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync()
    if (!perm.granted) { setDenied(true); return }
    setDenied(false)
    const opts = { mediaTypes: 'images' as const, allowsEditing: true, aspect: [1, 1] as [number, number], quality: 0.9 }
    const res = from === 'camera' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts)
    const asset = res.canceled ? null : res.assets?.[0]
    if (asset) await upload(asset)
  }

  const removePhoto = async () => {
    setUploading(true)
    try {
      setUser(adapters.meFrom(await api.users.removeAvatar()))
      setPreview(null)
    } catch (e: unknown) {
      toast.error(errorText(e))
    } finally {
      setUploading(false)
    }
  }

  return (
    <StepLayout
      title={tr('onb.avatar.title')}
      subtitle={tr('onb.avatar.subtitle')}
      footer={
        <View style={styles.actions}>
          {uri ? (
            <Button label={tr('onb.continue')} onPress={adv.next} variant="primary" size="lg" block disabled={uploading} />
          ) : (
            <>
              <Button label={tr('onb.avatar.choose')} onPress={() => sheet.open()} variant="primary" size="lg" block disabled={uploading} />
              <Button label={tr('onb.notNow')} onPress={adv.next} variant="ghost" size="md" block disabled={uploading} />
            </>
          )}
        </View>
      }
    >
      <View style={styles.well}>
        <View style={[styles.disc, { backgroundColor: t.colors.surfaceSunken }]}>
          <Touchable onPress={() => sheet.open()} feedback="scale" noAutoHitSlop accessibilityLabel={tr('onb.avatar.change')} accessibilityRole="button">
            <View style={{ opacity: uploading ? 0.4 : 1 }}>
              {uri ? (
                <Image source={{ uri }} style={[styles.img, { backgroundColor: t.colors.surface }]} contentFit="cover" transition={160} />
              ) : (
                <Avatar name={user?.full} seed={user?.id} size={96} />
              )}
            </View>
            {uploading ? <View style={styles.overlay}><Spinner /></View> : null}
            <View style={[styles.fab, { backgroundColor: t.colors.accent, borderColor: t.colors.bg }]}>
              <Icon name="camera" size={15} color={t.colors.textOnAccent} />
            </View>
          </Touchable>
        </View>
      </View>

      {denied ? (
        <Notice tone="warning" icon="lock" actionLabel={tr('onb.openSettings')} onAction={() => { void Linking.openSettings() }}>
          {tr('onb.avatar.permission')}
        </Notice>
      ) : null}

      <ActionSheet
        visible={sheet.visible}
        onClose={sheet.close}
        title={tr('onb.avatar.sheetTitle')}
        actions={[
          { label: tr('onb.avatar.take'), icon: 'camera', onPress: () => void pick('camera') },
          { label: tr('onb.avatar.library'), icon: 'gallery', onPress: () => void pick('library') },
          { label: tr('onb.avatar.remove'), icon: 'trash', destructive: true, hidden: !uri, onPress: () => void removePhoto() },
        ]}
      />
    </StepLayout>
  )
}

const styles = StyleSheet.create({
  actions: { gap: space.xs },
  well: { alignItems: 'center', paddingVertical: space.xl },
  disc: { width: 120, height: 120, borderRadius: 60, alignItems: 'center', justifyContent: 'center' },
  img: { width: 96, height: 96, borderRadius: 48 },
  overlay: { position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, alignItems: 'center', justifyContent: 'center' },
  fab: { position: 'absolute', bottom: 0, end: 0, width: 30, height: 30, borderRadius: 15, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
})
