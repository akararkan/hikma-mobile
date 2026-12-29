/* Steps 7 to 11 and the contacts Settings screens: what the code is not allowed to do with a phone book. Run: npm run test:signup */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const FEATURE = join(dirname(fileURLToPath(import.meta.url)), '..', '..')    // src/features/signup
const SRC = join(FEATURE, '..', '..')
const ROOT = join(SRC, '..')
const code = (f) => readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/.*$/gm, '$1')
const read = (...p) => code(join(SRC, ...p))

test('the address book is read with the phoneNumbers field only: no name, email, photo, note, birthday or address is ever asked for', () => {
  const hook = read('features', 'signup', 'hooks', 'useContactsFinder.ts')
  const fields = [...hook.matchAll(/Contacts\.Fields\.(\w+)/g)].map(m => m[1])
  assert.deepEqual([...new Set(fields)], ['PhoneNumbers'])
  assert.ok(!/\b(firstName|lastName|\.name\b|emails?\b|image|imageAvailable|note|birthday|addresses)\b/.test(hook), 'the hook looks at more than phone numbers')
  assert.ok(!/getContactByIdAsync|getPagedContactsAsync|writeContactToFileAsync|shareContactAsync|addContactAsync/.test(hook))
})

test('only the contact flow module touches `phoneNumbers`, and no screen or component does', () => {
  for (const f of [['features', 'signup', 'screens', 'ContactsScreen.tsx'], ['features', 'signup', 'components', 'ContactsPanel.tsx'], ['features', 'signup', 'components', 'PersonRow.tsx'],
    ['features', 'settings', 'screens', 'SettingsContactsScreen.tsx'], ['features', 'settings', 'screens', 'SettingsDiscoveryScreen.tsx']]) {
    const src = read(...f)
    assert.ok(!/phoneNumbers|\.number\b|numbers:/.test(src), f.join('/'))
  }
  const flow = read('features', 'signup', 'lib', 'contactsFlow.ts')
  assert.ok(/phoneNumbers/.test(flow))
})

test('the request builders have no name, email or label parameter', () => {
  const api = read('features', 'signup', 'api', 'meApi.ts')
  const match = api.slice(api.indexOf('match: (r: MatchRequest)'), api.indexOf('disconnect:'))
  assert.match(match, /\{ numbers: r\.numbers, offset: r\.offset, storeEdges: r\.storeEdges \}/)
  assert.ok(!/name|email|label|photo/i.test(match.replace(/\/\*[\s\S]*?\*\//g, '')))
  const iface = api.slice(api.indexOf('export interface MatchRequest'), api.indexOf('export interface MatchEntry'))
  assert.ok(!/name|email/i.test(iface))
})

test('no console, logger, analytics or alert call in the new settings screens or the boot hook', () => {
  for (const f of [['features', 'settings', 'screens', 'SettingsContactsScreen.tsx'], ['features', 'settings', 'screens', 'SettingsInterestsScreen.tsx'], ['features', 'settings', 'screens', 'SettingsDiscoveryScreen.tsx'], ['features', 'signup', 'hooks', 'useOnboardingResume.ts']]) {
    const src = read(...f)
    assert.ok(!/\bconsole\s*\./.test(src), f.join('/'))
    assert.ok(!/\b(logger|netLog|logApiError|Sentry|analytics|crashlytics)\b/i.test(src), f.join('/'))
    assert.ok(!/\bAlert\.alert\b/.test(src), f.join('/'))
  }
})

test('a phone number or a code is never put in a toast, a route parameter or storage by the new code', () => {
  for (const f of ['hooks/useContactsFinder.ts', 'components/ContactsPanel.tsx', 'screens/ContactsScreen.tsx', 'screens/FollowScreen.tsx']) {
    const src = read('features', 'signup', ...f.split('/'))
    assert.ok(!/toast\.\w+\([^)]*(number|phone)/i.test(src), f)
    assert.ok(!/(router\.(push|replace)|params:)[^\n]*(number|phone)/i.test(src), f)
    assert.ok(!/storage\.(set|get)Item|secureStorage|mmkv/i.test(src), f)
  }
})

test('the old client-side SHA-256 contact sync is no longer offered anywhere in Settings', () => {
  const src = read('features', 'settings', 'screens', 'SettingsDiscoveryScreen.tsx')
  assert.ok(!/contactHash|hashContacts|contactsSync|device\/contacts|getContactsAsync|requestPermissionsAsync/.test(src))
  assert.ok(/\/settings\/contacts/.test(src))
  const contacts = read('features', 'settings', 'screens', 'SettingsContactsScreen.tsx')
  assert.ok(!/contactHash|hashContacts|contactsSync/.test(contacts))
})

test('app.json tells the truth about contacts, and READ_CONTACTS stays declared for the explicit "all contacts" choice', () => {
  const app = JSON.parse(readFileSync(join(ROOT, 'app.json'), 'utf8')).expo
  const plugin = app.plugins.find(p => Array.isArray(p) && p[0] === 'expo-contacts')
  const text = plugin[1].contactsPermission
  assert.ok(!/hash/i.test(text), 'it must not say the numbers are hashed on the device')
  assert.match(text, /encrypted/i)
  assert.match(text, /one-way/i)
  assert.match(text, /names/i)
  assert.ok(app.android.permissions.includes('android.permission.READ_CONTACTS'))
  assert.ok(!app.android.permissions.includes('android.permission.WRITE_CONTACTS'))
})
