// Every Button variant on the DEFAULT palettes: Oxford fills, legible ink, no green, no black-on-colour.
// (The reported bug: buttons green with black text — a saved server accent was recolouring them. The default must
// be Oxford; only an explicit swatch choice may recolour.) colors.ts imports React Native, so the palettes are read as
// SOURCE, like palette.test.mjs. Run: node --test src/shared/theme/__tests__/buttonSkins.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
const colors = read('../colors.ts')
const button = read('../../ui/Button.tsx')
const prefs = read('../prefs.ts')

const block = (name) => {
  const start = colors.indexOf(`export const ${name}: Palette = {`)
  assert.ok(start >= 0, name)
  const end = colors.indexOf('\n}\n', start)
  const out = {}
  for (const m of colors.slice(start, end).matchAll(/^\s+(\w+):\s*'(#[0-9A-Fa-f]{6})'/gm)) out[m[1]] = m[2]
  return out
}
const palettes = { light: block('lightPalette'), dark: block('darkPalette') }

const rgb = (hex) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
const lum = (hex) => { const [r, g, b] = rgb(hex).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
const hsl = (hex) => {
  const [r, g, b] = rgb(hex); const max = Math.max(r, g, b); const min = Math.min(r, g, b); const l = (max + min) / 2; const d = max - min
  if (d === 0) return { h: 0, s: 0, l }
  const s = d / (1 - Math.abs(2 * l - 1))
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return { h: ((h * 60) + 360) % 360, s, l }
}
const isGreen = (hex) => { const { h, s } = hsl(hex); return s > 0.2 && h >= 75 && h <= 170 }
const isYellowish = (hex) => { const { h, s, l } = hsl(hex); return s > 0.35 && h >= 38 && h <= 75 && l > 0.2 }

// Button.tsx `case` → the palette tokens it paints with. The drift guard below fails if the Button stops using them.
const VARIANTS = {
  primary:   { bg: 'accent',  fg: 'textOnAccent' },
  danger:    { bg: 'danger',  fg: 'textOnDanger' },
  scholar:   { bg: 'scholar', fg: 'textOnScholar' },
  onDark:    { bg: 'cta',     fg: 'textOnCta' },
  tinted:    { bg: 'accentSoft', fg: 'accentText' },
  secondary: { bg: 'surface', fg: 'text' },
}

test('drift guard: the Button still paints each variant with the tokens this test checks', () => {
  for (const [name, v] of Object.entries(VARIANTS)) {
    assert.ok(button.includes(`case '${name}'`), `variant ${name}`)
    assert.ok(button.includes(`bg: c.${v.bg}`), `${name} fill token ${v.bg}`)
    assert.ok(button.includes(`fg: c.${v.fg}`), `${name} ink token ${v.fg}`)
  }
})

test('the primary action is Oxford blue with a WHITE label in both schemes', () => {
  assert.equal(palettes.light.accent.toLowerCase(), '#002147')             // Oxford Blue
  assert.equal(palettes.light.textOnAccent.toUpperCase(), '#FFFFFF')
  assert.equal(palettes.dark.accent.toLowerCase(), '#1f4e7e')              // the Oxford plate at night
  assert.equal(palettes.dark.textOnAccent.toUpperCase(), '#FFFFFF')
  for (const scheme of ['light', 'dark']) {
    const { h, s } = hsl(palettes[scheme].accent)
    assert.ok(h >= 195 && h <= 230 && s > 0.3, `${scheme} accent is blue (hue ${h.toFixed(0)}°)`)
  }
})

test('no default Button fill is green or yellow, in either scheme', () => {
  for (const scheme of ['light', 'dark']) {
    for (const [name, v] of Object.entries(VARIANTS)) {
      const bg = palettes[scheme][v.bg]
      assert.ok(!isGreen(bg), `${scheme} ${name} fill ${bg} is green`)
      assert.ok(!isYellowish(bg), `${scheme} ${name} fill ${bg} is yellow`)
    }
  }
})

test('every solid variant has a label that clears 4.5:1 on its fill', () => {
  for (const scheme of ['light', 'dark']) {
    for (const [name, v] of Object.entries(VARIANTS)) {
      const bg = palettes[scheme][v.bg]; const fg = palettes[scheme][v.fg]
      assert.ok(contrast(fg, bg) >= 4.5, `${scheme} ${name}: ${fg} on ${bg} is ${contrast(fg, bg).toFixed(2)}:1`)
    }
  }
})

test('never a near-black label on a saturated coloured fill, except the documented light-plate-at-night danger', () => {
  for (const scheme of ['light', 'dark']) {
    for (const [name, v] of Object.entries(VARIANTS)) {
      const bg = hsl(palettes[scheme][v.bg]); const fg = hsl(palettes[scheme][v.fg])
      const coloured = bg.s > 0.35 && bg.l > 0.2 && bg.l < 0.85
      // black / slate ink = dark AND neutral. Saturated Oxford navy (#002147) on a pale plate is the brand pairing, not black.
      const nearBlack = fg.l < 0.18 && fg.s < 0.3
      const documented = scheme === 'dark' && name === 'danger'              // dark danger is a LIGHT rose plate carrying dark ink
      const navyOnCerulean = name === 'onDark'                                  // Oxford navy ink on cerulean: the ox.ac.uk pattern, 8.6:1
      if (coloured && nearBlack && !documented && !navyOnCerulean) assert.fail(`${scheme} ${name}: dark ink on a coloured fill`)
    }
  }
})

test('the server default accents (the old green and Oxford itself) mean "no override" in the app', () => {
  assert.match(prefs, /NO_OVERRIDE_ACCENTS\s*=\s*new Set\(\[[^\]]*'#002147'[^\]]*\]\)/)
  assert.match(prefs, /NO_OVERRIDE_ACCENTS\s*=\s*new Set\(\[[^\]]*'#1b7f5a'[^\]]*\]\)/)
  assert.match(prefs, /accentColor: HEX\.test\(rawAccent\) && !isNoOverrideAccent\(rawAccent\) \? rawAccent : null/)
})
