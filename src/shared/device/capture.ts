/* =========================================================
   The ONE capture path for photos from the phone's camera
   (docs/fixes/BRIEF.md §4.3). Re-exported by image-picker.ts
   as `launchCameraAsync`, so every screen that takes a photo
   (post, story, avatar, cover, chat, QnA…) runs it with no
   change of its own.

   Order (§4.3 step 3): capture → read the EXIF facts → keep
   only those (orientation, location yes/no, lens side) →
   planCapture → if a flip is planned: the manipulator applies
   the orientation FIRST, then downsizes, then flips, then
   re-encodes (which drops all EXIF). Location is removed for
   every other photo at upload (mediaTier.mustRewrite).

   When the OS does not say which camera took the picture
   (Android, web) nothing is flipped: the OS camera's own
   choice stands, and the quirk table says what it is.
   ========================================================= */
import { Platform } from 'react-native'
import * as Picker from 'expo-image-picker'
import { ImageManipulator, SaveFormat } from '@/shared/device/image-manipulator'
import { planCapture } from '@/shared/lib/imageOrientation'
import { exifFacts, type ExifFacts } from '@/shared/lib/exifFacts'
import { cameraQuirk } from '@/shared/device/cameraQuirks'
import { saveSelfiesAsPreviewed } from '@/shared/device/cameraPrefs'
import { pushBusy } from '@/shared/update/busyPort'

/** Downscale before flipping, so a huge photo never sits in memory twice (§9 #6). Above every upload tier. */
const MAX_EDGE = 4096

type Asset = Picker.ImagePickerAsset & { exifFacts?: ExifFacts | null }

async function finish(asset: Asset, saveMirrored: boolean): Promise<Asset> {
  if (asset.type && asset.type !== 'image') return asset          // videos: the OS camera's own rule (see quirks)
  const facts = exifFacts(asset.exif)
  /* The full dictionary (it may hold the exact location) never leaves this function. */
  const clean: Asset = { ...asset, exif: null, exifFacts: facts }
  const facing = facts?.facing
  if (!facing) return clean
  const plan = planCapture({ facing, libraryMirrored: cameraQuirk(Platform.OS, 'system-photo', facing).libraryMirrored, saveMirrored })
  if (!plan.flipHorizontal) return clean
  try {
    const ctx = ImageManipulator.manipulate(asset.uri)             // orientation is applied on load
    const w = asset.width || 0, h = asset.height || 0
    if (Math.max(w, h) > MAX_EDGE) ctx.resize(h > w ? { height: MAX_EDGE } : { width: MAX_EDGE })
    ctx.flip('horizontal')
    const img = await ctx.renderAsync()
    const out = await img.saveAsync({ format: SaveFormat.JPEG, compress: 0.92 })
    return {
      ...clean,
      uri: out.uri, width: out.width, height: out.height,
      mimeType: 'image/jpeg',
      fileName: (asset.fileName || 'photo').replace(/\.[^.]+$/, '') + '.jpg',
      fileSize: undefined,
      /* Re-encoded: upright, flipped as planned, no EXIF left at all. */
      exifFacts: { orientation: 1, location: false, facing },
    }
  } catch {
    return clean                                                    // fail open: the OS camera's file is still a photo
  }
}

export async function launchCameraAsync(options?: Picker.ImagePickerOptions): Promise<Picker.ImagePickerResult> {
  /* The camera is open: no update prompt over it (docs/update/BRIEF.md 4.8). */
  const releaseBusy = pushBusy('camera')
  let res: Picker.ImagePickerResult
  try { res = await Picker.launchCameraAsync({ ...options, exif: true }) } finally { releaseBusy() }
  if (res.canceled || !res.assets?.length) return res
  const saveMirrored = saveSelfiesAsPreviewed()
  const assets = await Promise.all(res.assets.map(a => finish(a, saveMirrored)))
  return { ...res, assets }
}
