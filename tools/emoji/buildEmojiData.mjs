// buildEmojiData.mjs — generates src/features/messaging/emoji/emojiData.ts (docs/chat/BRIEF.md §14).
//
// No download: the emoji set comes from this Node's own ICU (`\p{RGI_Emoji}`, Unicode ${process.versions.unicode}),
// so it is exactly the set the standard recommends: every single emoji, every keycap, every flag the standard lists,
// and the ZWJ sequences built from two parts (plus families and couples). Skin-tone variants are left out of the grid.
// Names (for search) come from Python's unicodedata where it knows the code point, and flags are named with
// Intl.DisplayNames. Groups are Unicode BLOCKS until the owner approves Unicode's emoji-test.txt, which carries the
// official groups and order; this script then switches to it (pass its path as the first argument).
//
// Usage: node tools/emoji/buildEmojiData.mjs [path/to/emoji-test.txt]
import { writeFileSync, readFileSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { isExcludedEmoji } from '../../src/features/messaging/emoji/excludedEmoji.ts'

const RGI = /^\p{RGI_Emoji}$/v
const ZWJ = '\u200D', VS = '\uFE0F'
const cp = (n) => String.fromCodePoint(n)
const rgiForm = (s) => (RGI.test(s) ? s : RGI.test(s + VS) ? s + VS : null)

// ── the official file, when present (approved download) ──────────────────────────────────────────────────────────
const testFile = process.argv[2]
let groups
if (testFile && existsSync(testFile)) {
  groups = []
  let cur = null
  for (const line of readFileSync(testFile, 'utf8').split('\n')) {
    const g = line.match(/^# group: (.+)$/)
    if (g) { if (g[1] === 'Component') { cur = null; continue } cur = { label: g[1], emoji: [] }; groups.push(cur); continue }
    const m = line.match(/^[0-9A-F ]+;\s+fully-qualified\s+#\s+(\S+)/)
    if (cur && m && !/[\u{1F3FB}-\u{1F3FF}]/u.test(m[1])) cur.emoji.push(m[1])
  }
} else {
  // ── generated from ICU ─────────────────────────────────────────────────────────────────────────────────────────
  const singles = []
  for (let n = 0x2000; n <= 0x1FFFF; n++) {
    if ((n >= 0x1F3FB && n <= 0x1F3FF) || (n >= 0x1F9B0 && n <= 0x1F9B3) || (n >= 0x1F1E6 && n <= 0x1F1FF)) continue
    const f = rgiForm(cp(n)); if (f) singles.push(f)
  }
  const keycaps = [...'#*0123456789'].map((k) => k + VS + '\u20E3').filter((s) => RGI.test(s))
  const flags = []
  for (let a = 0; a < 26; a++) for (let b = 0; b < 26; b++) {
    const s = cp(0x1F1E6 + a) + cp(0x1F1E6 + b); if (RGI.test(s)) flags.push(s)
  }
  const tag = (code) => '\u{1F3F4}' + [...code].map((c) => cp(0xE0000 + c.charCodeAt(0))).join('') + '\u{E007F}'
  const tagFlags = ['gbeng', 'gbsct', 'gbwls'].map(tag).filter((s) => RGI.test(s))
  const bare = singles.map((s) => s.replace(VS, ''))
  const zwj = new Set()
  for (const x of bare) for (const y of bare) {
    for (const s of [x + ZWJ + y, x + VS + ZWJ + y, x + ZWJ + y + VS, x + VS + ZWJ + y + VS]) if (RGI.test(s)) { zwj.add(s); break }
  }
  const fam = ['\u{1F468}', '\u{1F469}', '\u{1F466}', '\u{1F467}', '\u{1F9D1}', '\u{1F9D2}']
  const seqs = (k) => (k === 0 ? [[]] : seqs(k - 1).flatMap((p) => fam.map((f) => [...p, f])))
  for (const k of [3, 4]) for (const p of seqs(k)) { const s = p.join(ZWJ); if (RGI.test(s)) zwj.add(s) }
  const people = ['\u{1F468}', '\u{1F469}', '\u{1F9D1}']
  for (const a of people) for (const b of people) for (const mid of ['\u2764\uFE0F', '\u2764\uFE0F' + ZWJ + '\u{1F48B}', '\u{1F91D}']) {
    const s = a + ZWJ + mid + ZWJ + b; if (RGI.test(s)) zwj.add(s)
  }
  const isFlagish = (s) => /^\u{1F3F3}|^\u{1F3F4}/u.test(s)
  const blocks = [
    ['Faces and people', (n) => (n >= 0x1F600 && n <= 0x1F64F) || (n >= 0x1F910 && n <= 0x1F9FF) || (n >= 0x1FAC0 && n <= 0x1FAFF) || (n >= 0x1F466 && n <= 0x1F487)],
    ['Nature, food and things', (n) => n >= 0x1F300 && n <= 0x1F5FF],
    ['Travel and places', (n) => n >= 0x1F680 && n <= 0x1F6FF],
    ['More things', (n) => n >= 0x1FA70 && n <= 0x1FABF],
    ['Symbols', () => true],
  ]
  groups = blocks.map(([label]) => ({ label, emoji: [] }))
  const place = (s) => {
    const n = s.codePointAt(0)
    const i = blocks.findIndex(([, test]) => test(n)); groups[i].emoji.push(s)
  }
  const ordered = [...singles, ...[...zwj].filter((s) => !isFlagish(s))]
    .sort((a, b) => a.codePointAt(0) - b.codePointAt(0) || a.length - b.length)
  ordered.forEach(place)
  groups.find((g) => g.label === 'Symbols').emoji.push(...keycaps)
  const flagNames = new Intl.DisplayNames(['en'], { type: 'region' })
  const regionOf = (f) => [...f].map((c) => String.fromCharCode(c.codePointAt(0) - 0x1F1E6 + 65)).join('')
  flags.sort((a, b) => (flagNames.of(regionOf(a)) || '').localeCompare(flagNames.of(regionOf(b)) || ''))
  groups.push({ label: 'Flags', emoji: [...[...zwj].filter(isFlagish), ...tagFlags, ...flags] })
}

// ── what the app never offers (owner, 2026-12-26; rules in excludedEmoji.ts) ─────────────────────────────────────
for (const g of groups) g.emoji = g.emoji.filter((s) => !isExcludedEmoji(s))

// ── names for search ─────────────────────────────────────────────────────────────────────────────────────────────
const all = [...new Set(groups.flatMap((g) => g.emoji))]
const codepoints = [...new Set(all.flatMap((s) => [...s].map((c) => c.codePointAt(0))))]
const py = `import sys, json, unicodedata\nprint(json.dumps({c: unicodedata.name(chr(int(c)), '') for c in sys.argv[1:]}))`
const pyNames = JSON.parse(execFileSync('python3', ['-I', '-c', py, ...codepoints.map(String)], { encoding: 'utf8', maxBuffer: 1 << 24 }))
const region = new Intl.DisplayNames(['en'], { type: 'region' })
const names = {}
for (const s of all) {
  const parts = [...s].map((c) => c.codePointAt(0))
  let name
  if (parts.length === 2 && parts.every((n) => n >= 0x1F1E6 && n <= 0x1F1FF)) {
    const code = parts.map((n) => String.fromCharCode(n - 0x1F1E6 + 65)).join('')
    name = `flag ${region.of(code) || ''} ${code}`
  } else if (parts[0] === 0x1F3F4 && parts.length > 2 && parts[1] >= 0xE0000) {
    const code = parts.slice(1, -1).map((n) => String.fromCharCode(n - 0xE0000)).join('')
    name = `flag ${{ gbeng: 'England', gbsct: 'Scotland', gbwls: 'Wales' }[code] || code}`
  } else {
    name = parts.filter((n) => n !== 0x200D && n !== 0xFE0F && n !== 0x20E3).map((n) => pyNames[n] || '').join(' ')
    if (parts.includes(0x20E3)) name = `keycap ${s[0]}`
  }
  name = name.toLowerCase().replace(/\s+/g, ' ').trim()
  if (name) names[s] = name
}

const out = `/* GENERATED by tools/emoji/buildEmojiData.mjs — do not edit by hand (docs/chat/BRIEF.md §14).
   Source: ${testFile && existsSync(testFile) ? 'Unicode emoji-test.txt' : `this machine's ICU (Unicode ${process.versions.unicode}), grouped by Unicode block`}.
   ${all.length} emoji (skin-tone variants are offered by the system keyboard, not this grid); ${Object.keys(names).length} have search names. */

export interface EmojiGroup { readonly key: string; readonly label: string; readonly emoji: readonly string[] }

export const EMOJI_GROUPS: readonly EmojiGroup[] = ${JSON.stringify(groups.map((g, i) => ({ key: `g${i}`, label: g.label, emoji: g.emoji })))}

/** Lower-case English search names. Emoji newer than this name source have none and are found by browsing. */
export const EMOJI_NAMES: Readonly<Record<string, string>> = ${JSON.stringify(names)}
`
writeFileSync(new URL('../../src/features/messaging/emoji/emojiData.ts', import.meta.url), out)
console.log(groups.map((g) => `${g.label}: ${g.emoji.length}`).join('\n'), `\nnames: ${Object.keys(names).length}/${all.length}`)
