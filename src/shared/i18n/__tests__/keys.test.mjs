/* i18n coverage (docs/QNA.md, STORIES.md, EXPLORE.md §Strings):
     1. every key the app code uses exists in en, ar AND ckb;
     2. ar / ckb have exactly en's keys (no orphans) and no empty strings;
     3. {{placeholders}} match across languages, so a draft cannot drop `{{count}}`.
   Runs under plain Node (type stripping) — the locale files only `import type`. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import en from '../locales/en.ts'
import ar from '../locales/ar.ts'
import ckb from '../locales/ckb.ts'
import { REQUIRED_FORMS, PLURAL_CATEGORIES } from '../plural.ts'

const SRC = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const LOCALES = { en, ar, ckb }

/* A PLURAL LEAF is an object with an `other` string whose keys are all CLDR categories (src/shared/i18n/plural.ts):
   it counts as ONE key, `{ __plural: forms }`, so en can carry two forms and Arabic six. */
const isPluralLeaf = (v) => v && typeof v === 'object' && typeof v.other === 'string' && Object.keys(v).every(k => PLURAL_CATEGORIES.includes(k))
function flatten(obj, prefix = '', out = {}) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k
    if (isPluralLeaf(v)) out[key] = { __plural: v }
    else if (v && typeof v === 'object') flatten(v, key, out)
    else out[key] = v
  }
  return out
}
const present = (v) => typeof v === 'string' || (v && typeof v === 'object' && v.__plural)
const forms = (v) => (typeof v === 'string' ? [v] : Object.values(v.__plural))
const flat = Object.fromEntries(Object.entries(LOCALES).map(([l, o]) => [l, flatten(o)]))

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    if (name === '__tests__' || name === 'node_modules') continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) yield* walk(p)
    else if (/\.(ts|tsx|js|jsx)$/.test(name) && !p.includes(join('i18n', 'locales'))) yield p
  }
}

/* A quoted string literal that starts with one of the i18next namespaces is a key (backticks are skipped: they are
   prose in comments — `auth.js`, `job.state` — and no call site builds a key from a template). */
const NS = Object.keys(en).join('|')
const KEY = new RegExp(`['"]((?:${NS})(?:\\.[A-Za-z0-9_]+)+)['"]`, 'g')

const used = new Map()   // key -> first file
for (const file of walk(SRC)) {
  const text = readFileSync(file, 'utf8')
  for (const m of text.matchAll(KEY)) if (!used.has(m[1])) used.set(m[1], file.replace(SRC, 'src'))
}

test('there are i18n keys in use (the scan is not vacuous)', () => {
  assert.ok(used.size > 150, `only ${used.size} keys found`)
})

test('every key used by the app exists in en, ar and ckb', () => {
  const missing = []
  for (const [key, file] of used) {
    for (const lang of Object.keys(flat)) if (!present(flat[lang][key])) missing.push(`${lang}: ${key}  (${file})`)
  }
  assert.deepEqual(missing, [])
})

test('ar and ckb have exactly the keys of en, none empty', () => {
  const base = Object.keys(flat.en)
  for (const lang of ['ar', 'ckb']) {
    const keys = Object.keys(flat[lang])
    assert.deepEqual(base.filter(k => !keys.includes(k)), [], `${lang} is missing keys`)
    assert.deepEqual(keys.filter(k => !base.includes(k)), [], `${lang} has keys en does not`)
    assert.deepEqual(keys.filter(k => forms(flat[lang][k]).some(f => !String(f).trim())), [], `${lang} has empty strings`)
  }
})

test('{{placeholders}} are identical across languages (a plural form may drop {{count}})', () => {
  const ph = (s, dropCount) => [...String(s).matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map(m => m[1]).filter(n => !(dropCount && n === 'count')).sort().join(',')
  const all = (v, dropCount) => new Set(forms(v).map(f => ph(f, dropCount)))
  const bad = []
  for (const key of Object.keys(flat.en)) {
    const plural = typeof flat.en[key] !== 'string' || typeof flat.ar[key] !== 'string' || typeof flat.ckb[key] !== 'string'
    const base = all(flat.en[key], plural)
    for (const lang of ['ar', 'ckb']) {
      const got = all(flat[lang][key], plural)
      // every form of every language uses the same placeholder set as English's (forms of one message agree with each other)
      if (got.size !== 1 || base.size !== 1 || [...got][0] !== [...base][0]) bad.push(`${lang}: ${key}`)
    }
  }
  assert.deepEqual(bad, [])
})

test('plural leaves carry every CLDR form their language requires (Arabic: six)', () => {
  const missing = []
  for (const lang of Object.keys(flat)) {
    for (const [key, v] of Object.entries(flat[lang])) {
      if (!v || typeof v !== 'object' || !v.__plural) continue
      for (const cat of REQUIRED_FORMS[lang] ?? ['one', 'other']) if (typeof v.__plural[cat] !== 'string') missing.push(`${lang}: ${key} lacks "${cat}"`)
    }
  }
  assert.deepEqual(missing, [])
})

test('a plural form that uses {{count}} in `other` uses it in every language (the number is never lost)', () => {
  const lost = []
  for (const key of Object.keys(flat.en)) {
    const e = flat.en[key]
    const enOther = typeof e === 'string' ? e : e.__plural.other
    if (!/\{\{\s*count\s*\}\}/.test(enOther)) continue
    for (const lang of ['ar', 'ckb']) {
      const v = flat[lang][key]
      const other = typeof v === 'string' ? v : v.__plural.other
      if (!/\{\{\s*count\s*\}\}/.test(other)) lost.push(`${lang}: ${key}`)
    }
  }
  assert.deepEqual(lost, [])
})
