/* =========================================================
   CAMERA_QUIRKS — does the camera path hand us a MIRRORED file?
   (docs/fixes/BRIEF.md §4.3 step 1). This is the ONLY place
   that knows; planCapture (imageOrientation.ts) is the only
   place that decides the flip. A phone brand with its own
   habit gets a row here, never an `if` in a screen (§9 #10).

   `measured: false` = taken from library documentation, not
   yet from the test card (docs/fixes/PHASE0_REPORT.md §b).
   Fill those from the owner's photos, then set measured.

   Pure: no React Native imports, so node --test runs it.
   ========================================================= */
import type { Facing } from '../lib/imageOrientation.ts'

/** system-photo = the phone's own camera app (expo-image-picker launchCameraAsync);
 *  camera-video = the in-app recorder (expo-camera CameraView, reels). */
export type CaptureSource = 'system-photo' | 'camera-video'
export type QuirkPlatform = 'ios' | 'android' | 'web'

export interface CameraQuirk {
  /** The file we get back is mirrored compared with the scene. */
  readonly libraryMirrored: boolean
  /** We can change it in the file without re-encoding (a library option exists). */
  readonly controllable: boolean
  readonly measured: boolean
  readonly note: string
}

type Key = `${QuirkPlatform}.${CaptureSource}.${Facing}`

export const CAMERA_QUIRKS: Readonly<Record<Key, CameraQuirk>> = {
  'ios.system-photo.back': { libraryMirrored: false, controllable: false, measured: false, note: 'Back camera is never mirrored' },
  'ios.system-photo.front': { libraryMirrored: false, controllable: false, measured: false,
    note: 'iOS saves selfies un-mirrored by default ("Mirror Front Camera" off)' },
  'android.system-photo.back': { libraryMirrored: false, controllable: false, measured: false, note: 'Back camera is never mirrored' },
  'android.system-photo.front': { libraryMirrored: false, controllable: false, measured: false,
    note: 'Depends on the brand\'s camera app; the picker gives no lens name, so the app cannot tell front from back here' },
  'web.system-photo.back': { libraryMirrored: false, controllable: false, measured: false, note: 'Browser <input capture> hands over the OS camera file' },
  'web.system-photo.front': { libraryMirrored: false, controllable: false, measured: false, note: 'Browser <input capture> hands over the OS camera file' },
  'ios.camera-video.back': { libraryMirrored: false, controllable: true, measured: false, note: 'Back camera is never mirrored' },
  'ios.camera-video.front': { libraryMirrored: true, controllable: false, measured: false,
    note: 'expo-camera 57 sets isVideoMirrored only when mirror=true; AVFoundation mirrors front video by default. Needs a native patch to un-mirror' },
  'android.camera-video.back': { libraryMirrored: false, controllable: true, measured: false, note: 'Back camera is never mirrored' },
  'android.camera-video.front': { libraryMirrored: false, controllable: true, measured: false,
    note: 'expo-camera 57: MIRROR_MODE_ON_FRONT_ONLY only when mirror=true' },
  'web.camera-video.back': { libraryMirrored: false, controllable: false, measured: false, note: 'expo-camera web cannot record' },
  'web.camera-video.front': { libraryMirrored: false, controllable: false, measured: false, note: 'expo-camera web cannot record' },
}

const UNKNOWN: CameraQuirk = { libraryMirrored: false, controllable: false, measured: false, note: 'Unknown platform' }

export function cameraQuirk(platform: string, source: CaptureSource, facing: Facing): CameraQuirk {
  const p: QuirkPlatform | null = platform === 'ios' || platform === 'android' || platform === 'web' ? platform : null
  return p ? CAMERA_QUIRKS[`${p}.${source}.${facing}`] : UNKNOWN
}
