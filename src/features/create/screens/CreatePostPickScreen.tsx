/* =========================================================
   /create/post/pick — choose photos and videos (spec §3.5).

   A gallery grid (newest first, camera as the first tile, album
   switcher), numbered multi-select up to 10, a large preview in
   the item's TRUE shape with its ratio, and all the permission
   states: full, limited ("add more photos"), denied (one button
   to settings). The system picker is always available as the
   way around a denied permission — never a dead screen.

   Choosing "Next" prepares the files exactly as the classic
   composer does (size / type checks, the 30 MiB video rule with
   Trim, tier downscale), then continues to Edit.
   ========================================================= */
import React from 'react'
import { ActivityIndicator, Linking, StyleSheet, View, useWindowDimensions } from 'react-native'
import { FlashList } from '@shopify/flash-list'
import { Image } from 'expo-image'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import * as ML from '@/shared/device/media-library-legacy'
import * as ImagePicker from '@/shared/device/image-picker'
import { getInfoAsync } from '@/shared/device/file-system-legacy'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { AppSheet, Button, Chip, EmptyState, Icon, Text, Touchable, toast } from '@/shared/ui'
import { checkAssets } from '@/features/media/services/fileMeta'
import { prepareUploads, type PickedAsset } from '@/features/media/services/mediaTier'
import { offerVideoTooLarge, type VideoAsset } from '@/features/media/services/videoTrim'
import { videoLangOf } from '@/features/media/services/videoLimit'
import { flow } from '../services/flow'
import { analytics } from '../services/analytics'
import { useAccountId } from '../hooks/usePublishQueue'
import { useFlow } from '../hooks/useFlow'
import { MAX_ITEMS, ratioLabel } from '../lib/steps.ts'
import type { DraftItem } from '../lib/drafts.ts'
import { StepFrame } from '../components/StepFrame'

type Perm = 'unknown' | 'granted' | 'limited' | 'denied'

interface Sel {
  id: string
  kind: 'IMAGE' | 'VIDEO'
  uri: string
  width: number
  height: number
  durationMs: number
  gallery?: ML.Asset
  picked?: PickedAsset & { duration?: number | null }
}

const GRID = 3
const mimeOf = (name: string, kind: 'IMAGE' | 'VIDEO') => {
  const ext = name.split('.').pop()?.toLowerCase()
  const map: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', gif: 'image/gif', mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm' }
  return (ext && map[ext]) || (kind === 'VIDEO' ? 'video/mp4' : 'image/jpeg')
}

export default function CreatePostPickScreen() {
  const t = useTheme()
  const c = t.colors
  const { t: tr } = useTranslation()
  const router = useRouter()
  const accountId = useAccountId()
  const f = useFlow()
  const { width } = useWindowDimensions()
  const [perm, setPerm] = React.useState<Perm>('unknown')
  const [assets, setAssets] = React.useState<ML.Asset[]>([])
  const [after, setAfter] = React.useState<string | undefined>()
  const [hasNext, setHasNext] = React.useState(true)
  const [loading, setLoading] = React.useState(false)
  const [albums, setAlbums] = React.useState<ML.Album[]>([])
  const [album, setAlbum] = React.useState<ML.Album | null>(null)
  const [albumsOpen, setAlbumsOpen] = React.useState(false)
  const [sel, setSel] = React.useState<Sel[]>([])
  const [focus, setFocus] = React.useState<Sel | null>(null)
  const [busy, setBusy] = React.useState(false)
  const vLang = videoLangOf((t.prefs as { language?: string }).language)

  /* Begin (or continue) the post flow for this account. */
  React.useEffect(() => {
    if (!accountId) return
    const r = flow.start('POST', accountId)
    if (!r.ok) router.replace('/create' as never)
  }, [accountId, router])

  const loadPerm = React.useCallback(async () => {
    try {
      let p = await ML.getPermissionsAsync(false, ['photo', 'video'])
      if (!p.granted && p.canAskAgain) p = await ML.requestPermissionsAsync(false, ['photo', 'video'])
      setPerm(p.granted ? (p.accessPrivileges === 'limited' ? 'limited' : 'granted') : 'denied')
    } catch { setPerm('denied') }   // a manifest without gallery access ends here — the system picker still works
  }, [])
  // eslint-disable-next-line react-hooks/set-state-in-effect -- subscribes to the OS permission (an external system) once on mount
  React.useEffect(() => { void loadPerm() }, [loadPerm])

  const loadPage = React.useCallback(async (reset: boolean) => {
    if (loading || (!reset && !hasNext)) return
    setLoading(true)
    try {
      const page = await ML.getAssetsAsync({
        first: 60, after: reset ? undefined : after, mediaType: ['photo', 'video'], sortBy: [[ML.SortBy.creationTime, false]], album: album ?? undefined,
      })
      setAssets(prev => (reset ? page.assets : [...prev, ...page.assets]))
      setAfter(page.endCursor); setHasNext(page.hasNextPage)
    } catch { setHasNext(false) } finally { setLoading(false) }
  }, [loading, hasNext, after, album])

  React.useEffect(() => {
    if (perm === 'granted' || perm === 'limited') {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- a new album / access level starts a fresh paged load of an external gallery
      setAssets([]); setAfter(undefined); setHasNext(true)
      void loadPage(true)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- reload only when access or the album changes
  }, [perm, album])

  React.useEffect(() => {
    if (perm === 'granted' || perm === 'limited') ML.getAlbumsAsync().then(a => setAlbums(a.filter(x => x.assetCount > 0))).catch(() => {})
  }, [perm])

  const toSel = (a: ML.Asset): Sel => ({
    id: `g:${a.id}`, kind: a.mediaType === 'video' ? 'VIDEO' : 'IMAGE', uri: a.uri, width: a.width, height: a.height, durationMs: Math.round((a.duration || 0) * 1000), gallery: a,
  })

  const toggle = (a: ML.Asset) => {
    const s = toSel(a)
    setFocus(s)
    setSel(prev => {
      if (prev.some(x => x.id === s.id)) return prev.filter(x => x.id !== s.id)
      if (prev.length >= MAX_ITEMS) { toast.warn(tr('create.pick.max', { count: MAX_ITEMS })); return prev }
      return [...prev, s]
    })
  }

  const addPicked = (res: ImagePicker.ImagePickerResult) => {
    if (res.canceled || !res.assets?.length) return
    const added: Sel[] = res.assets.map((a, i) => ({
      id: `p:${Date.now()}:${i}`, kind: a.type === 'video' || String(a.mimeType || '').startsWith('video') ? 'VIDEO' : 'IMAGE', uri: a.uri,
      width: a.width ?? 0, height: a.height ?? 0, durationMs: Math.round(Number(a.duration || 0)), picked: a as unknown as Sel['picked'],
    }))
    setSel(prev => [...prev, ...added].slice(0, MAX_ITEMS)); setFocus(added[added.length - 1] ?? null)
  }
  const openCamera = async () => { try { addPicked(await ImagePicker.launchCameraAsync({ mediaTypes: ['images', 'videos'], quality: 1 })) } catch (e) { toast.error(String((e as Error)?.message || e)) } }
  const openSystem = async () => {
    try { addPicked(await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], allowsMultipleSelection: true, selectionLimit: Math.max(1, MAX_ITEMS - sel.length), quality: 1 })) }
    catch (e) { toast.error(String((e as Error)?.message || e)) }
  }

  /* ---- Next: resolve + check + prepare, exactly like the classic composer ---- */
  const resolveOne = async (s: Sel): Promise<PickedAsset & { duration?: number | null }> => {
    if (s.picked) return s.picked
    const a = s.gallery!
    let uri = a.uri
    try { const info = await ML.getAssetInfoAsync(a); uri = info.localUri || info.uri || uri } catch { /* keep the library uri */ }
    const info2: any = uri.startsWith('file:') ? await getInfoAsync(uri).catch(() => null) : null
    const size: number | undefined = info2?.exists ? info2.size : undefined
    return { uri, fileName: a.filename, mimeType: mimeOf(a.filename, s.kind), type: s.kind === 'VIDEO' ? 'video' : 'image', width: a.width, height: a.height, duration: s.durationMs, fileSize: size ?? null }
  }

  const next = async () => {
    if (!sel.length || busy) return
    setBusy(true)
    try {
      const resolved = await Promise.all(sel.map(resolveOne))
      const { ok, rejected } = checkAssets(resolved as never[], 'post')
      for (const v of rejected) {
        if (v.code === 'VIDEO_TOO_LARGE') {
          offerVideoTooLarge({
            asset: v.asset as unknown as VideoAsset, bytes: v.bytes || 0, lang: vLang, context: 'post',
            onAsset: () => { toast.info(tr('create.pick.compress')) }, onChooseAnother: () => { void openSystem() }, onProblem: m => toast.warn(m),
          })
        } else toast.warn(tr('create.pick.skipped', { name: (v.asset as { fileName?: string }).fileName || '' }))
      }
      if (!ok.length) return
      const ready = await prepareUploads(ok as unknown as PickedAsset[])
      const items: DraftItem[] = ready.map((a, i) => {
        const video = String(a.type || '').startsWith('video') || String(a.mimeType || '').startsWith('video')
        const name = (a.fileName as string) || a.uri.split('/').pop() || `item-${i}`
        return {
          id: `${Date.now().toString(36)}-${i}`, uri: a.uri, mediaKind: video ? 'VIDEO' : 'IMAGE', width: a.width ?? undefined, height: a.height ?? undefined,
          durationMs: (a as { duration?: number | null }).duration ? Number((a as { duration?: number | null }).duration) : undefined,
          bytes: Number(a.fileSize ?? 0) || undefined, name, mime: (a.mimeType as string) || mimeOf(name, video ? 'VIDEO' : 'IMAGE'),
        }
      })
      flow.setItems(items)
      flow.setStep('edit')
      analytics.stepCompleted('POST', 'pick')
      router.push('/create/post/edit' as never)
    } catch (e) {
      toast.error(String((e as Error)?.message || e))
    } finally { setBusy(false) }
  }

  const cell = Math.floor((Math.min(width, 640) - 2) / GRID)
  const data = React.useMemo<(ML.Asset | 'camera')[]>(() => ['camera', ...assets], [assets])
  const order = (a: ML.Asset) => sel.findIndex(x => x.id === `g:${a.id}`)

  const permPanel = perm === 'denied' || perm === 'unknown'
  const existing = f.data.items.length

  return (
    <StepFrame
      kind="POST" step="pick" title={tr('create.pick.title')}
      primary={{ label: tr('create.pick.next'), onPress: next, disabled: !sel.length && !existing, loading: busy }}
      reason={!sel.length && !existing ? tr('create.pick.needOne') : null}
      secondary={<Button label={tr('create.pick.textOnly')} variant="ghost" onPress={() => router.replace('/compose' as never)} />}
    >
      {/* Large preview: the item's TRUE shape, never cropped. */}
      <View style={[styles.preview, { backgroundColor: c.surfaceSunken }]}>
        {focus ? (
          <>
            <Image source={{ uri: focus.uri }} style={StyleSheet.absoluteFill} contentFit="contain" accessibilityLabel={ratioLabel(focus.width, focus.height)} />
            {ratioLabel(focus.width, focus.height) ? <View style={[styles.ratio, { backgroundColor: c.overlayChip }]}><Text variant="footnote" style={{ color: c.overlayText }}>{ratioLabel(focus.width, focus.height)}</Text></View> : null}
          </>
        ) : <Icon name="gallery" size={36} color={c.textFaint} />}
      </View>

      <View style={styles.bar}>
        <Chip label={album?.title || tr('create.pick.allPhotos')} icon="down" onPress={() => setAlbumsOpen(true)} />
        <Text variant="footnote" tone="muted" style={styles.count}>{tr('create.pick.selected', { count: sel.length })}</Text>
      </View>

      {perm === 'limited' ? (
        <View style={[styles.note, { backgroundColor: c.accentSoft }]}>
          <Text variant="footnote" style={styles.flex}>{tr('create.pick.limited')}</Text>
          <Button label={tr('create.pick.addMore')} size="sm" variant="tinted" onPress={() => { void ML.presentPermissionsPickerAsync(['photo', 'video']).then(() => loadPage(true)) }} />
        </View>
      ) : null}

      {permPanel ? (
        <View style={styles.flex}>
          <EmptyState
            icon="gallery" title={tr('create.pick.denied')}
            actionLabel={tr('create.pick.openSettings')} onAction={() => { void Linking.openSettings() }}
            secondaryLabel={tr('create.pick.openCamera')} onSecondary={() => { void openSystem() }}
          />
        </View>
      ) : (
        <FlashList
          data={data} numColumns={GRID} keyExtractor={(a: ML.Asset | 'camera') => (a === 'camera' ? 'camera' : a.id)}
          onEndReached={() => { void loadPage(false) }} onEndReachedThreshold={0.6}
          ListEmptyComponent={loading ? <ActivityIndicator style={{ margin: space.xl }} /> : <Text variant="body" tone="muted" style={{ textAlign: 'center', margin: space.xl }}>{tr('create.pick.empty')}</Text>}
          renderItem={({ item }: { item: ML.Asset | 'camera' }) => item === 'camera' ? (
            <Touchable onPress={() => { void openCamera() }} feedback="tint" accessibilityRole="button" accessibilityLabel={tr('create.pick.camera')}
              style={[styles.cell, { width: cell, height: cell, backgroundColor: c.surfaceSunken }]}>
              <Icon name="camera" size={26} color={c.textSecondary} />
              <Text variant="footnote" tone="secondary">{tr('create.pick.camera')}</Text>
            </Touchable>
          ) : (
            <Touchable onPress={() => toggle(item)} feedback="none" noAutoHitSlop accessibilityRole="checkbox"
              accessibilityState={{ checked: order(item) >= 0 }}
              accessibilityLabel={order(item) >= 0 ? tr('create.pick.badge', { n: order(item) + 1 }) : item.filename}
              style={{ width: cell, height: cell }}>
              <Image source={{ uri: item.uri }} style={StyleSheet.absoluteFill} contentFit="cover" recyclingKey={item.id} />
              {item.mediaType === 'video' ? <View style={[styles.duration, { backgroundColor: c.overlayChip }]}><Icon name="play" size={11} color={c.overlayText} /><Text variant="micro" style={{ color: c.overlayText }}>{fmt(item.duration)}</Text></View> : null}
              <View style={[styles.badge, order(item) >= 0 ? { backgroundColor: c.accent, borderColor: c.accent } : { borderColor: c.overlayText }]}>
                {order(item) >= 0 ? <Text variant="micro" style={{ color: c.textOnAccent }}>{order(item) + 1}</Text> : null}
              </View>
            </Touchable>
          )}
        />
      )}

      <AppSheet visible={albumsOpen} onClose={() => setAlbumsOpen(false)} title={tr('create.pick.albums')} detents={['half', 'full']} initialDetent="half" modal>
        <Touchable onPress={() => { setAlbum(null); setAlbumsOpen(false) }} feedback="tint" style={styles.albumRow}><Text variant="body" style={styles.flex}>{tr('create.pick.allPhotos')}</Text></Touchable>
        {albums.map(a => (
          <Touchable key={a.id} onPress={() => { setAlbum(a); setAlbumsOpen(false) }} feedback="tint" style={styles.albumRow}>
            <Text variant="body" style={styles.flex}>{a.title}</Text><Text variant="footnote" tone="muted">{a.assetCount}</Text>
          </Touchable>
        ))}
      </AppSheet>
    </StepFrame>
  )
}

const fmt = (s?: number | null) => { const n = Math.round(s || 0); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}` }

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  preview: { height: 220, alignItems: 'center', justifyContent: 'center' },
  ratio: { position: 'absolute', end: space.sm, bottom: space.sm, paddingHorizontal: space.sm, paddingVertical: 2, borderRadius: 10 },
  bar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.md, paddingVertical: space.xs2 },
  count: { marginStart: 'auto' },
  note: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.xs2 },
  cell: { alignItems: 'center', justifyContent: 'center', gap: 4 },
  badge: { position: 'absolute', top: 6, end: 6, width: 24, height: 24, borderRadius: 12, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  duration: { position: 'absolute', bottom: 4, start: 4, flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 5, paddingVertical: 1, borderRadius: 8 },
  albumRow: { flexDirection: 'row', alignItems: 'center', minHeight: 52, paddingHorizontal: space.lg },
})
