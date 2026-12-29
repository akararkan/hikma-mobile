/* =========================================================
   Remix (Reels Viewer §5.1 P3, backend REELS_VIEWER.md v2 §D).

   Side by side with the original: the viewer records or picks
   their own clip, chooses whose sound plays (original / mine /
   both), and the SERVER composes the remix — trimmed to the
   original's length, moderated like any reel, carrying
   `remixOf` so every viewer sees "Remix with @a".

   Offered only when the creator allowed it (`permissions.remix`,
   default OFF). The upload goes through the app's one media
   pipeline (api.media.upload) and the 30 MiB rule (guardPickedVideo
   with Trim to fit); the server answers 202 and the remix appears
   in the creator's own reels when it is ready.
   ========================================================= */
import React from 'react'
import { ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { Image } from 'expo-image'
import { StatusBar } from 'expo-status-bar'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { api, errorText } from '@/shared/api'
import * as ImagePicker from '@/shared/device/image-picker'
import { useAuthGate } from '@/shared/session/AuthContext'
import { toUploadFile } from '@/shared/platform/files'
import { guardPickedVideo } from '@/features/media/services/videoTrim'
import { videoLangOf } from '@/features/media/services/videoLimit'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { setback, shape, space } from '@/shared/theme/tokens'
import { Button, Icon, Text, Touchable, toast } from '@/shared/ui'
import { STAGE } from '@/features/reels/components/skin'
import { canRemixOf, viewerOf } from '@/features/reels/components/viewerFields'
import type { ViewPost } from '@/features/reels/components/types'
import { fillText, reelErrorText, reelText } from '@/features/reels/lib/viewerStrings'
import { cleanHandle, handleRun, viewerLang } from '@/features/reels/lib/viewerText'
import { remixAudioOptions, remixMaxSeconds, type RemixAudio } from '@/features/reels/lib/remix'

const MAX_CAPTION = 500
const POLL_MS = 3000
const POLL_FOR_MS = 180_000

type Clip = { uri: string; durationMs: number | null; asset: any }

export default function ReelsRemixScreen() {
  const t = useTheme()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const gate = useAuthGate()
  const lang = viewerLang(t.language)
  const S = reelText(lang)
  const { id } = useLocalSearchParams<{ id: string }>()

  const [original, setOriginal] = React.useState<ViewPost | null>(null)
  const [loadError, setLoadError] = React.useState<any>(null)
  const [clip, setClip] = React.useState<Clip | null>(null)
  const [audio, setAudio] = React.useState<RemixAudio>('BOTH')
  const [caption, setCaption] = React.useState('')
  const [stage, setStage] = React.useState<'idle' | 'uploading' | 'sending'>('idle')
  const [progress, setProgress] = React.useState(0)
  /* One key per screen visit: a retried "Remix" after a dropped answer is one remix. */
  const [idemKey] = React.useState(() => `remix:${id}:${Date.now().toString(36)}`)
  /* "Choose another" from the size alert re-opens the library through this ref. */
  const pickAgain = React.useRef<() => void>(() => {})

  React.useEffect(() => {
    if (!id) return
    let alive = true
    api.reels.item(id)
      .then((p: any) => { if (alive) setOriginal(p as ViewPost) })
      .catch((e: any) => { if (alive) setLoadError(e) })
    return () => { alive = false }
  }, [id])

  const v = viewerOf(original)
  const handle = cleanHandle(v.handle || original?._author?.handle || '')
  const allowed = canRemixOf(original)
  const maxSeconds = remixMaxSeconds((original as any)?.durationMs)
  const poster = original?.media?.[0]?.poster || original?.media?.[0]?.url || null

  const adopt = React.useCallback((asset: any) => {
    setClip({ uri: asset.uri, durationMs: typeof asset.duration === 'number' ? asset.duration : null, asset })
  }, [])

  const pick = React.useCallback(async (from: 'camera' | 'library') => {
    const perm = from === 'camera'
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync()
    if (!perm.granted) { toast.warn(from === 'camera' ? 'Camera access is off' : 'Photo library access is off'); return }
    const res = from === 'camera'
      ? await ImagePicker.launchCameraAsync({ mediaTypes: ['videos'], videoMaxDuration: maxSeconds, quality: 1 })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos'], videoMaxDuration: maxSeconds, quality: 1 })
    const asset = res.canceled ? null : res.assets?.[0]
    if (!asset) return
    /* The same 30 MiB rule as every upload — with Trim to fit instead of a dead end. */
    const ok = guardPickedVideo(asset as any, {
      context: 'post', lang: videoLangOf((t.prefs as any)?.language),
      onAsset: adopt, onChooseAnother: () => pickAgain.current(), onProblem: m => toast.warn(m),
    })
    if (ok) adopt(ok)
  }, [maxSeconds, adopt, t.prefs])
  React.useEffect(() => { pickAgain.current = () => { void pick('library') } }, [pick])

  /* After the 202 the remix is the server's job; tell the person when it lands. */
  const watch = React.useCallback((remixId: string) => {
    const started = Date.now()
    const tick = async () => {
      try {
        const job = await api.reels.remixStatus(remixId)
        if (job.status === 'READY') {
          toast.ok(S.remixReady, job.reelId ? { label: S.remix, onPress: () => router.push(`/reels/${job.reelId}`) } : undefined)
          return
        }
        if (job.status === 'FAILED') { toast.error(S.remixFailed); return }
      } catch { /* a blip — keep waiting */ }
      if (Date.now() - started < POLL_FOR_MS) setTimeout(() => { void tick() }, POLL_MS)
    }
    setTimeout(() => { void tick() }, POLL_MS)
  }, [S, router])

  const submit = React.useCallback(async () => {
    if (!clip || !id || stage !== 'idle') return
    if (gate !== 'allow') { router.push('/(auth)/sign-in'); return }
    setStage('uploading')
    setProgress(0)
    try {
      const uploaded: any = await api.media.upload(toUploadFile(clip.asset), {
        type: 'VIDEO',
        onProgress: (f: number) => setProgress(f),
      })
      const mediaId = uploaded?.mediaId || uploaded?.id
      if (!mediaId) throw Object.assign(new Error('upload returned no id'), { code: 'REMIX_SOURCE_INVALID' })
      setStage('sending')
      const job = await api.reels.remix(id, { mediaId: String(mediaId), audio, caption: caption.trim() || undefined }, idemKey)
      toast.info(S.remixProcessing)
      if (job?.remixId) watch(job.remixId)
      router.back()
    } catch (e: any) {
      toast.error(reelErrorText(e, lang, e?.status != null && typeof e.status === 'number' ? errorText(e) : (e?.message || S.actionFailed)))
      setStage('idle')
    }
  }, [clip, id, stage, gate, router, audio, caption, S, lang, watch, idemKey])

  const busy = stage !== 'idle'

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <StatusBar style="light" />
      <View style={styles.header}>
        <Touchable onPress={() => router.back()} feedback="scale" accessibilityLabel="Close" style={styles.headerBtn}>
          <Icon name="close" size={22} color={STAGE.fg} />
        </Touchable>
        <Text variant="headline" color={STAGE.fg} align="center" style={{ flex: 1 }}>{S.remix}</Text>
        <View style={styles.headerBtn} />
      </View>

      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.lg, paddingBottom: insets.bottom + space.xl }} keyboardShouldPersistTaps="handled">
        {loadError ? (
          <Text variant="callout" color={STAGE.fgMuted} align="ui">{reelErrorText(loadError, lang, S.unavailable)}</Text>
        ) : !original ? (
          <Text variant="callout" color={STAGE.fgMuted} align="ui">{S.loading}</Text>
        ) : !allowed ? (
          <Text variant="callout" color={STAGE.fgMuted} align="ui">{reelErrorText({ code: 'REMIX_DISABLED' }, lang, S.unavailable)}</Text>
        ) : (
          <>
            {/* Side by side, the way it will look: the original on the start side, yours on the end. */}
            <View style={styles.pair}>
              <View style={styles.half}>
                {poster ? <Image source={{ uri: poster }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
                <Text variant="caption" weight="700" color={STAGE.fg} style={styles.halfLabel} numberOfLines={1}>{handleRun(handle)}</Text>
              </View>
              <Touchable
                onPress={() => { void pick('camera') }}
                disabled={busy}
                feedback="dim"
                style={[styles.half, styles.mine]}
                accessibilityRole="button"
                accessibilityLabel={S.remixPick}
              >
                {clip ? (
                  <>
                    <Icon name="checkCircle" size={28} color={STAGE.fg} filled />
                    <Text variant="caption" color={STAGE.fgMuted} align="center">
                      {clip.durationMs ? `${Math.round(clip.durationMs / 1000)}s` : ''}
                    </Text>
                  </>
                ) : (
                  <>
                    <Icon name="camera" size={28} color={STAGE.fg} />
                    <Text variant="caption" color={STAGE.fgMuted} align="center">{S.remixPick}</Text>
                  </>
                )}
              </Touchable>
            </View>

            <Text variant="footnote" color={STAGE.fgMuted} align="ui">
              {fillText(S.remixWith, { handle: handleRun(handle) })} · ≤ {maxSeconds}s
            </Text>

            <View style={styles.row}>
              <Button label="Record" onPress={() => { void pick('camera') }} variant="onDark" size="md" disabled={busy} style={{ flex: 1 }} />
              <Button label="Choose from library" onPress={() => { void pick('library') }} variant="onDark" size="md" disabled={busy} style={{ flex: 1 }} />
            </View>

            <View style={{ gap: space.sm }}>
              <Text variant="subhead" weight="700" color={STAGE.fg} align="ui">{S.remixAudio}</Text>
              <View style={styles.row} accessibilityRole="radiogroup">
                {remixAudioOptions(S).map(o => (
                  <Touchable
                    key={o.value}
                    onPress={() => setAudio(o.value)}
                    disabled={busy}
                    feedback="dim"
                    accessibilityRole="radio"
                    accessibilityState={{ checked: audio === o.value }}
                    style={[styles.chip, audio === o.value ? styles.chipOn : null]}
                  >
                    <Text variant="caption" weight="700" color={audio === o.value ? STAGE.fg : STAGE.fgMuted} align="center">{o.label}</Text>
                  </Touchable>
                ))}
              </View>
            </View>

            <TextInput
              value={caption}
              onChangeText={x => setCaption(x.slice(0, MAX_CAPTION))}
              placeholder="Write a caption…"
              placeholderTextColor={STAGE.fgFaint}
              selectionColor={t.colors.cta}
              multiline
              editable={!busy}
              style={[styles.input, { fontSize: t.type.callout.fontSize }]}
            />

            <Button
              label={stage === 'uploading' ? `${S.remixUploading} ${Math.round(progress * 100)}%` : S.remix}
              onPress={() => { void submit() }}
              disabled={!clip || busy}
              loading={stage === 'sending'}
              variant="primary"
              size="lg"
              block
            />
          </>
        )}
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: STAGE.black },
  header: { height: 48, flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.sm },
  headerBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  pair: { flexDirection: 'row', gap: space.xs, aspectRatio: 9 / 8 },
  half: {
    flex: 1, overflow: 'hidden', backgroundColor: STAGE.tile, alignItems: 'center', justifyContent: 'center', gap: space.xs,
    ...setback(shape.chip), borderCurve: 'continuous',
  },
  halfLabel: { position: 'absolute', bottom: space.sm, start: space.sm, end: space.sm },
  mine: { borderWidth: 1, borderColor: STAGE.hairline, borderStyle: 'dashed' },
  row: { flexDirection: 'row', gap: space.sm },
  chip: {
    flex: 1, minHeight: 44, paddingHorizontal: space.sm, alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: STAGE.hairline, ...setback(shape.chip), borderCurve: 'continuous',
  },
  chipOn: { backgroundColor: STAGE.glassSoft, borderColor: 'rgba(255,255,255,0.5)' },
  input: {
    minHeight: 80, maxHeight: 160, padding: space.md, color: STAGE.fg,
    backgroundColor: 'rgba(255,255,255,0.08)', ...setback(shape.field), borderCurve: 'continuous', textAlignVertical: 'top',
  },
})
