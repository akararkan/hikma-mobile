/* =========================================================
   Video caption tracks (backend VIDEO_COMPRESSION.md
   "Captions — BF2"): WebVTT files uploaded per language
   (ckb / kmr / ar / en). The video id is the media asset id.

   expo-video cannot side-load an external WebVTT file (it only
   lists tracks embedded in the stream), so the cues are parsed
   here and drawn over the player by <CaptionOverlay/>.
   Only plain cue text is kept: the server already refuses any
   markup beyond WebVTT's own cue tags, and those tags are
   stripped, so nothing from a track is ever interpreted.
   ========================================================= */
import { http } from '@/shared/api/http.js'

import { parseVtt, type CaptionTrack, type Cue } from '@/features/media/lib/vtt'

export { cueAt, parseVtt, preferredTrack, type CaptionTrack, type Cue } from '@/features/media/lib/vtt'

export async function listCaptions(videoId: string): Promise<CaptionTrack[]> {
  try {
    const rows = await http.get(`/api/v1/media/videos/${videoId}/captions`, undefined, { quiet: [403, 404] })
    return Array.isArray(rows) ? rows : []
  } catch { return [] }   // not public yet, no pipeline row, older server: simply no captions
}

const cueCache = new Map<string, Cue[]>()

export async function loadCues(track: CaptionTrack): Promise<Cue[]> {
  const hit = cueCache.get(track.url)
  if (hit) return hit
  const body = await http.get(track.url, undefined, { headers: { Accept: 'text/vtt' } })
  const cues = parseVtt(typeof body === 'string' ? body : '')
  cueCache.set(track.url, cues)
  return cues
}
