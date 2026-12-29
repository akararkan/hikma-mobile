/* =========================================================
   WebVTT parsing (pure — no React Native, unit-tested with
   node --test). Only plain cue text survives: cue tags are
   stripped, entities decoded, nothing is interpreted.
   ========================================================= */

export interface CaptionTrack { language: string; label: string; url: string; sizeBytes?: number }
export interface Cue { start: number; end: number; text: string }

const TIME = /(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{3})/
const toSec = (m: RegExpMatchArray) => (Number(m[1] || 0) * 3600) + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000

/** Parse a WebVTT body into cues (pure; exported for tests). Tolerant of CRLF, cue ids, settings and NOTE blocks. */
export function parseVtt(body: string): Cue[] {
  const out: Cue[] = []
  const blocks = String(body || '').replace(/\r\n?/g, '\n').split(/\n{2,}/)
  for (const block of blocks) {
    const lines = block.split('\n').filter(l => l.length > 0)
    const i = lines.findIndex(l => l.includes('-->'))
    if (i < 0) continue
    const [a, b] = lines[i].split('-->')
    const s = a.match(TIME)
    const e = b?.match(TIME)
    if (!s || !e) continue
    const text = lines.slice(i + 1).join('\n')
      .replace(/<[^>]*>/g, '')                   // cue tags (<c>, <i>, <v Name>, timestamps) — text only
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ')
      .trim()
    if (text) out.push({ start: toSec(s), end: toSec(e), text })
  }
  return out.sort((x, y) => x.start - y.start)
}

/** The cue(s) showing at `t` seconds, joined. */
export function cueAt(cues: Cue[], t: number): string {
  let text = ''
  for (const c of cues) {
    if (c.start > t) break
    if (t <= c.end) text = text ? `${text}\n${c.text}` : c.text
  }
  return text
}

/** Pick the track to show by default: the reader's language, then any. */
export function preferredTrack(tracks: CaptionTrack[], lang: string): CaptionTrack | null {
  const want = String(lang || '').toLowerCase().startsWith('ku') ? 'ckb' : String(lang || '').toLowerCase()
  return tracks.find(t => t.language === want) || tracks[0] || null
}

