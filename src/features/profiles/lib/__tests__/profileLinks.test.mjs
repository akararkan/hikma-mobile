// Links and contacts on a profile page. Run: node --test src/features/profiles/lib/__tests__/
import test from 'node:test'
import assert from 'node:assert/strict'
import { contactAction, profileLinkItems, webUrl } from '../profileLinks.ts'

test('only http(s) addresses open; a bare domain gets https', () => {
  assert.equal(webUrl('example.org'), 'https://example.org')
  assert.equal(webUrl('http://example.org/a'), 'http://example.org/a')
  assert.equal(webUrl('javascript:alert(1)'), null)
  assert.equal(webUrl('ftp://example.org'), null)
  assert.equal(webUrl('not a url'), null)
  assert.equal(webUrl(''), null)
})

test('contacts open only through safe addresses, else they are copied', () => {
  assert.deepEqual(contactAction('EMAIL', 'name@example.org'), { kind: 'open', url: 'mailto:name@example.org' })
  assert.equal(contactAction('EMAIL', 'not-an-email').kind, 'copy')
  assert.deepEqual(contactAction('PHONE', '+90 (555) 000-0000'), { kind: 'open', url: 'tel:+905550000000' })
  assert.deepEqual(contactAction('WHATSAPP', '+90 555 000 0000'), { kind: 'browser', url: 'https://wa.me/905550000000' })
  assert.deepEqual(contactAction('TELEGRAM', '@example_user'), { kind: 'browser', url: 'https://t.me/example_user' })
  assert.deepEqual(contactAction('TELEGRAM', 'https://t.me/example_user'), { kind: 'browser', url: 'https://t.me/example_user' })
  assert.equal(contactAction('TELEGRAM', '?x=<script>').kind, 'copy')
  assert.equal(contactAction('SKYPE', 'live:example').kind, 'copy')
})

test('private rows and broken links are left out; websites read as their address', () => {
  const items = profileLinkItems(
    [
      { id: 1, platform: 'PERSONAL_WEBSITE', url: 'https://www.example.org/', label: 'Personal Website' },
      { id: 2, platform: 'INSTAGRAM', url: 'instagram.com/example', label: 'Instagram' },
      { id: 5, platform: 'YOUTUBE', url: 'https://youtube.com/@example', label: 'Youtube' },
      { id: 3, platform: 'OTHER', url: 'javascript:void(0)' },
      { id: 4, platform: 'GITHUB', url: 'https://github.com/example', isPublic: false },
    ],
    [
      { id: 9, platform: 'EMAIL', value: 'name@example.org' },
      { id: 10, platform: 'TELEGRAM', value: 'example_user', isPublic: false },
    ],
  )
  assert.deepEqual(items.map(i => [i.icon, i.label]), [['globe', 'example.org'], ['link', 'Instagram'], ['link', 'YouTube'], ['mail', 'name@example.org']])
})
