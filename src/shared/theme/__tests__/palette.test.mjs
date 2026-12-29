// UI-integrity audit regression tests for the palettes (docs/ui-audit/DEFECTS.md UI-M-018, brand rule).
// colors.ts imports React Native through tokens.ts, so the two palette blocks are read as SOURCE.
// Run: node --test src/shared/theme/__tests__/palette.test.mjs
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
const light = block('lightPalette')
const dark = block('darkPalette')
const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }

test('accent used as INK is legible on both grounds (UI-M-018)', () => {
  assert.ok(contrast(dark.accentInk, dark.bg) >= 4.5, `dark accentInk ${contrast(dark.accentInk, dark.bg).toFixed(2)}:1`)
  assert.ok(contrast(dark.accentInk, dark.surface) >= 4.5)
  assert.ok(contrast(light.accentInk, light.bg) >= 4.5)
})

test('light mode keeps the brand ink: accentInk === accent', () => {
  assert.equal(light.accentInk, light.accent)
})

test('the dark accent is a PLATE, not ink — the reason the token exists', () => {
  assert.ok(contrast(dark.accent, dark.bg) < 3, 'if this ever passes, accentInk could fall back to accent')
})

test('brand rule: no yellow / amber hue anywhere in the palettes', () => {
  for (const [name, p] of [['light', light], ['dark', dark]]) {
    for (const [k, hex] of Object.entries(p)) {
      const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
      const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2
      const s = max === min ? 0 : (l > 0.5 ? (max - min) / (2 - max - min) : (max - min) / (max + min))
      let h = 0
      if (max !== min) h = max === r ? ((g - b) / (max - min)) % 6 : max === g ? (b - r) / (max - min) + 2 : (r - g) / (max - min) + 4
      h = ((h * 60) + 360) % 360
      const yellowish = h >= 29 && h <= 68 && s > 0.35 && l > 0.15 && l < 0.95
      assert.ok(!yellowish, `${name}.${k} ${hex} is yellow/amber`)
    }
  }
})

/* ---- Chat v2 tokens (Notifications/Share/Chat brief §15.3) ---- */
const members = readFileSync(fileURLToPath(new URL('../chatMembers.ts', import.meta.url)), 'utf8')
const arr = (name) => [...members.slice(members.indexOf(`export const ${name}`), members.indexOf(']', members.indexOf(`export const ${name}`))).matchAll(/'(#[0-9A-Fa-f]{6})'/g)].map(m => m[1])
const hueOf = (hex) => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2
  const s = max === min ? 0 : (l > 0.5 ? (max - min) / (2 - max - min) : (max - min) / (max + min))
  let h = 0
  if (max !== min) h = max === r ? ((g - b) / (max - min)) % 6 : max === g ? (b - r) / (max - min) + 2 : (r - g) / (max - min) + 4
  return { h: ((h * 60) + 360) % 360, s, l }
}

test('chat text tokens meet 4.5:1 on the bubbles they sit on', () => {
  assert.ok(contrast(light.chatMeta, light.bubbleIn) >= 4.5, `light meta ${contrast(light.chatMeta, light.bubbleIn).toFixed(2)}`)
  assert.ok(contrast(dark.chatMeta, dark.bubbleIn) >= 4.5, `dark meta ${contrast(dark.chatMeta, dark.bubbleIn).toFixed(2)}`)
  assert.ok(contrast(light.chatMetaOut, light.bubbleOut) >= 4.5)
  assert.ok(contrast(dark.chatMetaOut, dark.bubbleOut) >= 4.5, `dark metaOut ${contrast(dark.chatMetaOut, dark.bubbleOut).toFixed(2)}`)
  assert.ok(contrast(light.chatDatePillText, light.chatDatePill) >= 4.5)
  assert.ok(contrast(dark.chatDatePillText, dark.chatDatePill) >= 4.5)
  assert.ok(contrast(light.bubbleOutText, light.bubbleOut) >= 4.5, 'sent bubble: white-ish on Oxford')
  assert.ok(contrast(light.bubbleInText, light.bubbleIn) >= 4.5)
  assert.ok(contrast(dark.bubbleInText, dark.bubbleIn) >= 4.5)
})

test('chat body text stays readable on the jump-to-message highlight and selected tint', () => {
  assert.ok(contrast(light.text, light.chatHighlight) >= 4.5)
  assert.ok(contrast(dark.text, dark.chatHighlight) >= 4.5, `dark ${contrast(dark.text, dark.chatHighlight).toFixed(2)}`)
  assert.ok(contrast(light.text, light.chatSelected) >= 4.5)
  assert.ok(contrast(dark.text, dark.chatSelected) >= 4.5)
})

test('group member name palette: 10 colours, no yellow, 4.5:1 on the received bubble in each scheme', () => {
  const L = arr('MEMBER_PALETTE_LIGHT'), D = arr('MEMBER_PALETTE_DARK')
  assert.equal(L.length, 10); assert.equal(D.length, 10)
  for (const hex of [...L, ...D]) {
    const { h, s, l } = hueOf(hex)
    assert.ok(!(h >= 29 && h <= 68 && s > 0.35 && l > 0.15 && l < 0.95), `${hex} is yellow/amber`)
  }
  for (const hex of L) assert.ok(contrast(hex, light.bubbleIn) >= 4.5, `light ${hex} ${contrast(hex, light.bubbleIn).toFixed(2)}`)
  for (const hex of D) assert.ok(contrast(hex, dark.bubbleIn) >= 4.5, `dark ${hex} ${contrast(hex, dark.bubbleIn).toFixed(2)}`)
})
