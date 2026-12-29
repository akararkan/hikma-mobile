// The in-app document reader's file rules. Run: node --test src/features/media/document/__tests__/
import test from 'node:test'
import assert from 'node:assert/strict'
import { docKindOf, extensionOf, isDocument, isWebUrl, rendersInline } from '../documentKind.ts'

test('the kind comes from the MIME type, then the name, then the address', () => {
  assert.equal(docKindOf({ mime: 'application/pdf', name: 'x.bin' }), 'pdf')
  assert.equal(docKindOf({ name: 'Thesis.PDF' }), 'pdf')
  assert.equal(docKindOf({ url: 'https://files.example.test/r/abc/paper.pdf?X-Amz-Signature=1#page=2' }), 'pdf')
  assert.equal(docKindOf({ mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), 'word')
  assert.equal(docKindOf({ name: 'data.xlsx' }), 'sheet')
  assert.equal(docKindOf({ url: 'https://example.test/talk.pptx' }), 'slides')
  assert.equal(docKindOf({ name: 'notes.txt' }), 'text')
})

test('web pages, pictures and videos are not documents', () => {
  for (const h of [{ url: 'https://example.test/article' }, { url: 'https://example.test/' }, { name: 'photo.jpg', mime: 'image/jpeg' },
    { mime: 'video/mp4' }, { url: 'https://example.test/a.html' }, {}]) {
    assert.equal(isDocument(h), false, JSON.stringify(h))
  }
})

test('extensions ignore the query, the fragment and dots in folders', () => {
  assert.equal(extensionOf('https://example.test/v1.2/file?name=a.pdf'), '')
  assert.equal(extensionOf('https://example.test/v1.2/file.PDF'), 'pdf')
  assert.equal(extensionOf('.hidden'), '')
})

test('only web addresses load in the reader', () => {
  assert.equal(isWebUrl('https://example.test/a.pdf'), true)
  assert.equal(isWebUrl('http://example.test/a.pdf'), true)
  for (const u of ['javascript:alert(1)', 'file:///etc/hosts', 'data:application/pdf;base64,AA', '', null]) assert.equal(isWebUrl(u), false)
})

test('iPhone draws every document kind; the web draws PDF and text; Android hands off', () => {
  assert.equal(rendersInline('pdf', 'ios'), true)
  assert.equal(rendersInline('word', 'ios'), true)
  assert.equal(rendersInline('pdf', 'web'), true)
  assert.equal(rendersInline('sheet', 'web'), false)
  assert.equal(rendersInline('pdf', 'android'), false)
  assert.equal(rendersInline('other', 'ios'), false)
})
