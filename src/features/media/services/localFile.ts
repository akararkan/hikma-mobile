/* =========================================================
   Remote URL → local file URI.

   expo-sharing and expo-media-library take FILE URIs; handing
   them the media proxy's http(s) URL throws on iOS and no-ops
   on Android. The proxy is public and honours Range (see the
   note atop chat/[id]/viewer.tsx), so a plain download with no
   auth plumbing is the whole job.

   CACHE FIRST. An image the user is looking at is already on
   disk (expo-image, cachePolicy "memory-disk", keyed by its
   URL), so saving or sharing it must not need the network at
   all — a save that "checks the internet" for a picture that is
   on screen is a bug, not a feature. Only a miss (a video, or an
   image evicted from the cache) falls through to a download.
   ========================================================= */
import * as FileSystem from '@/shared/device/file-system-legacy'
import { Image } from 'expo-image'

const KNOWN_EXT = /\.(jpe?g|png|webp|gif|heic|heif|avif|mp4|mov|m4v|webm)$/i

/** The image cache stores files under a hash with no extension, and
 *  MediaLibrary / the share sheet pick the type from the extension, so give the
 *  copy a real one. Sniffed from the first bytes — the URL can't be trusted to
 *  carry it (the media proxy serves ids, not filenames). */
async function sniffExtension(uri: string): Promise<string> {
  try {
    const b64 = await FileSystem.readAsStringAsync(uri, {
      encoding: FileSystem.EncodingType.Base64, position: 0, length: 16,
    })
    const bytes = Uint8Array.from(atob(b64), ch => ch.charCodeAt(0))
    const at = (i: number) => bytes[i]
    if (at(0) === 0xff && at(1) === 0xd8) return 'jpg'
    if (at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47) return 'png'
    if (at(0) === 0x47 && at(1) === 0x49 && at(2) === 0x46) return 'gif'
    if (at(0) === 0x52 && at(1) === 0x49 && at(2) === 0x46 && at(3) === 0x46) return 'webp'
  } catch { /* fall through to the default */ }
  return 'jpg'
}

/** A server-supplied name lands in a path — strip anything that could climb
 *  out of the cache directory (same rule as platform/files.js). */
function safeName(url: string, fallbackName: string): string {
  return (url.split('/').pop()?.split('?')[0] || fallbackName)
    .replace(/[/\\]/g, '_').replace(/^\.+/, '') || fallbackName
}

/** The already-downloaded copy of `url` from the image cache, copied to a
 *  file the native APIs accept — or null when it is not cached. Never throws:
 *  any failure just means "download it instead". */
async function fromImageCache(url: string, name: string): Promise<string | null> {
  try {
    const cached = await Image.getCachePathAsync(url)
    if (!cached) return null
    const src = cached.startsWith('file:') ? cached : `file://${cached}`
    const info = await FileSystem.getInfoAsync(src)
    if (!info.exists || !info.size) return null
    const file = KNOWN_EXT.test(name) ? name : `${name}.${await sniffExtension(src)}`
    const dest = `${FileSystem.cacheDirectory}${file}`
    await FileSystem.deleteAsync(dest, { idempotent: true })
    await FileSystem.copyAsync({ from: src, to: dest })
    return dest
  } catch {
    return null
  }
}

/** Return a file URI that native share/save APIs accept. Local URIs pass
 *  through untouched; a remote URL is taken from the image cache when it is
 *  there, and downloaded into the app cache when it is not. */
export async function toLocalFile(url: string, fallbackName = 'file'): Promise<string> {
  if (!/^https?:/i.test(url)) return url
  const name = safeName(url, fallbackName)
  const cached = await fromImageCache(url, name)
  if (cached) return cached
  const { uri } = await FileSystem.downloadAsync(url, `${FileSystem.cacheDirectory}${name}`)
  return uri
}
