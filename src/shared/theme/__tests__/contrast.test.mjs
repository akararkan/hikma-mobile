// Contrast gate on the theme's token PAIRS, light and dark (localization and accessibility brief §4.4):
// text 4.5:1 on every ground it is drawn on; text on a filled control 4.5:1 on that fill.
// The palettes are read as SOURCE, like palette.test.mjs, so the test does not depend on what colors.ts imports.
// Run: npm run test:style
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const src = readFileSync(fileURLToPath(new URL('../colors.ts', import.meta.url)), 'utf8')
const block = (name) => {
  const start = src.indexOf(`export const ${name}: Palette = {`)
  assert.ok(start >= 0, name)
  const end = src.indexOf('\n}\n', start)
  const out = {}
  for (const m of src.slice(start, end).matchAll(/^\s+(\w+):\s*'(#[0-9A-Fa-f]{6})'/gm)) out[m[1]] = m[2]
  return out
}
const SCHEMES = { light: block('lightPalette'), dark: block('darkPalette') }
const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }

/* Every tone the Text primitive can draw, on every ground a screen is built from. */
const TEXT = ['text', 'textSecondary', 'textMuted', 'textFaint', 'accentInk', 'link', 'danger', 'success', 'warning', 'scholar']
const GROUNDS = ['bg', 'bgSunken', 'bgElevated', 'surface', 'surfaceRaised', 'surfaceSunken']
/* Text on a fill: [text token, fill token]. */
const ON_FILL = [
  ['textOnAccent', 'accent'], ['textOnAccent', 'accentPressed'], ['textOnCta', 'cta'], ['textOnCta', 'ctaPressed'],
  ['textOnDanger', 'danger'], ['textOnDanger', 'dangerPressed'], ['textOnScholar', 'scholar'],
  ['bubbleOutText', 'bubbleOut'], ['bubbleInText', 'bubbleIn'], ['chatDatePillText', 'chatDatePill'],
  ['textInverse', 'surfaceInverse'], ['successText', 'successSoft'], ['warningText', 'warningSoft'],
  ['dangerText', 'dangerSoft'], ['infoText', 'infoSoft'], ['scholarText', 'scholarSoft'],
]

for (const [scheme, p] of Object.entries(SCHEMES)) {
  test(`${scheme}: every text tone reaches 4.5:1 on every ground`, () => {
    const low = []
    for (const t of TEXT) for (const g of GROUNDS) {
      if (!p[t] || !p[g]) continue
      const r = contrast(p[t], p[g])
      if (r < 4.5) low.push(`${t} ${p[t]} on ${g} ${p[g]} = ${r.toFixed(2)}`)
    }
    assert.deepEqual(low, [])
  })

  test(`${scheme}: text on a filled control reaches 4.5:1 on its fill`, () => {
    const low = []
    let checked = 0
    for (const [t, f] of ON_FILL) {
      if (!p[t] || !p[f]) continue
      checked += 1
      const r = contrast(p[t], p[f])
      if (r < 4.5) low.push(`${t} ${p[t]} on ${f} ${p[f]} = ${r.toFixed(2)}`)
    }
    assert.ok(checked >= 8, `only ${checked} pairs were found — the token names moved`)
    assert.deepEqual(low, [])
  })
}
