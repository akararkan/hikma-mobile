/* Device driver: Media picker (photos / videos).

   The app imports this module instead of `expo-image-picker` directly, so the native
   dependency has exactly one seam: swap it for a fake in a test or a preview
   (jest `moduleNameMapper`, or a Metro alias) without touching a feature.

   `launchCameraAsync` is the app's own: the one capture path (capture.ts) that applies
   the camera rule of docs/fixes/BRIEF.md §4.1 and drops EXIF location. A named export
   wins over the `export *` below, so every caller gets it. */
// eslint-disable-next-line import/export -- deliberate: the named export below replaces the library's launchCameraAsync (ES modules: a named export wins over export *)
export * from 'expo-image-picker'
// eslint-disable-next-line import/export -- see above
export { launchCameraAsync } from './capture'
