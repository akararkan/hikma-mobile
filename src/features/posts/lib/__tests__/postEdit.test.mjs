// The edit screen's rules: fields per type, Save, discard, patch body, version header, failures.
// Run: npm run test:postactions
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  EDIT_FIELDS, WIRE, REMOVE_MEDIA_WIRE, editKindOf, diffDraft, hasChanges, canSave, shouldAskDiscard, textEmptied,
  buildPatch, allowedWireNames, safeGeo, coverUrlFrom, patchHeaders, mapEditError, failureKey, canRemovePhoto, editedStamp, toWireVisibility,
  layoutKeyOf, layoutShapeOf,
} from '../postEdit.ts'

const draft = (o = {}) => ({ text: 'hello', location: '', visibility: 'PUBLIC', commentsOff: false, layout: null, coverUrl: null, ...o })

test('the field whitelist per post type (BRIEF 5.1)', () => {
  assert.deepEqual([...EDIT_FIELDS.TEXT], ['text', 'visibility', 'commentsOff'])
  assert.ok(EDIT_FIELDS.IMAGE.includes('layout') && EDIT_FIELDS.IMAGE.includes('location'))
  assert.ok(EDIT_FIELDS.VIDEO.includes('coverUrl') && EDIT_FIELDS.REEL.includes('coverUrl'))
  assert.ok(!EDIT_FIELDS.REEL.includes('location'))
  for (const k of ['VOICE', 'REPOST']) assert.deepEqual([...EDIT_FIELDS[k]], ['text', 'visibility', 'commentsOff'])
  for (const k of Object.keys(EDIT_FIELDS)) assert.ok(!EDIT_FIELDS[k].includes('media'), 'media files never change')
})

test('editKindOf', () => {
  assert.equal(editKindOf({ type: 'REEL' }), 'REEL')
  assert.equal(editKindOf({ type: 'VOICE_POST' }), 'VOICE')
  assert.equal(editKindOf({ type: 'REPOST' }), 'REPOST')
  assert.equal(editKindOf({ type: 'TEXT' }), 'TEXT')
  assert.equal(editKindOf({ type: 'EMBEDDED', media: [{ type: 'IMAGE' }, { type: 'IMAGE' }] }), 'IMAGE')
  assert.equal(editKindOf({ type: 'EMBEDDED', media: [{ type: 'VIDEO' }] }), 'VIDEO')
  assert.equal(editKindOf(null), 'TEXT')
})

test('Save is disabled until something changed, then on; off while saving, emptied, or cooling down', () => {
  const o = draft()
  assert.equal(canSave({ kind: 'TEXT', original: o, draft: draft(), saving: false }), false)
  assert.equal(canSave({ kind: 'TEXT', original: o, draft: draft({ text: 'hello!' }), saving: false }), true)
  assert.equal(canSave({ kind: 'TEXT', original: o, draft: draft({ text: 'hello!' }), saving: true }), false)
  assert.equal(canSave({ kind: 'TEXT', original: o, draft: draft({ text: '   ' }), saving: false }), false, 'a text post cannot be saved empty')
  assert.equal(canSave({ kind: 'IMAGE', original: o, draft: draft({ text: '' }), saving: false }), true, 'a photo post may have no caption')
  assert.equal(canSave({ kind: 'TEXT', original: o, draft: draft({ text: 'x' }), saving: false, cooldown: 12 }), false)
  assert.ok(textEmptied('TEXT', draft({ text: '' })) && !textEmptied('IMAGE', draft({ text: '' })))
})

test('a change to a field the type cannot edit does not count', () => {
  assert.equal(hasChanges('TEXT', draft(), draft({ location: 'Erbil', layout: 'GRID', coverUrl: 'x' })), false)
  assert.deepEqual(diffDraft('REEL', draft(), draft({ location: 'Erbil', coverUrl: 'u' })), ['coverUrl'])
  assert.deepEqual(diffDraft('IMAGE', draft({ location: ' a ' }), draft({ location: 'a' })), [], 'trimmed')
})

test('discard prompt: only with unsaved changes, never while saving or after saving', () => {
  const o = draft(); const d = draft({ commentsOff: true })
  assert.equal(shouldAskDiscard({ kind: 'TEXT', original: o, draft: o, saving: false }), false)
  assert.equal(shouldAskDiscard({ kind: 'TEXT', original: o, draft: d, saving: false }), true)
  assert.equal(shouldAskDiscard({ kind: 'TEXT', original: o, draft: d, saving: true }), false)
  assert.equal(shouldAskDiscard({ kind: 'TEXT', original: o, draft: d, saving: false, saved: true }), false)
})

test('the PATCH body carries only changed, allowed fields, under their wire names', () => {
  const o = draft({ location: 'Erbil' })
  const body = buildPatch('IMAGE', o, draft({ text: 'new', location: 'Duhok', visibility: 'ONLY_ME', commentsOff: true }))
  assert.deepEqual(body, { [WIRE.text]: 'new', [WIRE.location]: 'Duhok', [WIRE.visibility]: 'ONLY_ME', [WIRE.commentsOff]: true })
  assert.deepEqual(buildPatch('IMAGE', o, o), {}, 'nothing changed, nothing sent')
  for (const kind of Object.keys(EDIT_FIELDS)) {
    const wild = draft({ text: 't', location: 'l', visibility: 'ONLY_ME', commentsOff: true, layout: 'GRID', coverUrl: 'c' })
    const keys = Object.keys(buildPatch(kind, draft(), wild, k => ({ mode: 'GRID', arrangement: 'AUTO' })))
    for (const k of keys) assert.ok(allowedWireNames(kind).includes(k), `${kind} sent ${k}`)
  }
  assert.ok(allowedWireNames('IMAGE').includes(REMOVE_MEDIA_WIRE))
  assert.ok(!Object.keys(buildPatch('TEXT', draft(), draft({ location: 'x' }))).includes(WIRE.location))
})

test('layout rides along only for photo posts that changed it', () => {
  const body = buildPatch('IMAGE', draft({ layout: 'GRID' }), draft({ layout: 'SLIDES' }), k => layoutShapeOf(k, 3))
  assert.equal(body.layout.mode, 'CAROUSEL')
  assert.equal(layoutKeyOf({ mode: 'CAROUSEL' }, 3, null), 'SLIDES')
  assert.equal(layoutKeyOf({ mode: 'GRID', arrangement: 'ROWS' }, 3, null), 'ROWS')
  assert.equal(layoutKeyOf({ mode: 'GRID' }, 1, null), null, 'one picture: nothing to choose')
})

test('If-Match carries the version, quoted; an old server (no version) sends no header', () => {
  assert.deepEqual(patchHeaders(7), { 'If-Match': '"7"' })
  assert.deepEqual(patchHeaders('12'), { 'If-Match': '"12"' })
  assert.equal(patchHeaders(null), undefined)
  assert.equal(patchHeaders(undefined), undefined)
})

test('failures map by status and code, never by message text', () => {
  assert.equal(mapEditError({ status: 409, code: 'VERSION_CONFLICT' }).kind, 'conflict')
  assert.equal(mapEditError({ status: 412 }).kind, 'conflict')
  assert.equal(mapEditError({ status: 409 }).kind, 'conflict')
  assert.equal(mapEditError({ status: 400, code: 'FIELD_NOT_EDITABLE' }).kind, 'notEditable')
  assert.equal(mapEditError({ status: 429 }).kind, 'rate')
  assert.equal(mapEditError({ status: 404 }).kind, 'gone')
  assert.equal(mapEditError({ status: 400, code: 'CONTENT_REJECTED' }).kind, 'moderation')
  assert.equal(mapEditError({ status: 500, message: 'conflict' }).kind, 'generic')
  assert.equal(mapEditError({ status: 0, code: 'NETWORK_ERROR' }).kind, 'offline')
  assert.equal(mapEditError({ status: 500 }, { online: false }).kind, 'offline')
})

test('the copy for a failure', () => {
  assert.equal(failureKey({ kind: 'conflict' }), 'post.conflict')
  assert.equal(failureKey({ kind: 'offline' }), 'post.offline')
  assert.equal(failureKey({ kind: 'notEditable' }), 'post.editFailed', 'FIELD_NOT_EDITABLE is shown generically')
  assert.equal(failureKey({ kind: 'generic' }), 'post.editFailed')
})

test('remove one photo: never the last', () => {
  assert.equal(canRemovePhoto(1), false)
  assert.equal(canRemovePhoto(0), false)
  assert.equal(canRemovePhoto(2), true)
})

test('the Edited stamp and the wire audience', () => {
  assert.equal(editedStamp(null), '')
  assert.equal(editedStamp('nonsense'), '')
  assert.ok(editedStamp('2026-12-30T10:15:00Z').includes('2026'))
  assert.equal(toWireVisibility('FOLLOWERS'), 'FOLLOWERS_ONLY')
  assert.equal(toWireVisibility('ONLY_ME'), 'ONLY_ME')
  assert.equal(toWireVisibility(undefined), 'PUBLIC')
})

test('contract: location goes out as the NAME under locationName, and null clears it (PostEditPolicy)', () => {
  assert.equal(WIRE.location, 'locationName')
  const body = buildPatch('IMAGE', draft({ location: 'Erbil' }), draft({ location: '  ' }))
  assert.deepEqual(body, { locationName: null })
})

test('tags and mentions are never sent: the server refuses them (they come from the caption)', () => {
  for (const kind of Object.keys(EDIT_FIELDS)) {
    assert.ok(!EDIT_FIELDS[kind].includes('tags') && !EDIT_FIELDS[kind].includes('mentions'), kind)
    assert.ok(!allowedWireNames(kind).includes('tags') && !allowedWireNames(kind).includes('mentions'), kind)
    const body = buildPatch(kind, draft(), { ...draft({ text: 'new #tag @someone' }), tags: ['x'], mentions: ['u'] })
    assert.ok(!('tags' in body) && !('mentions' in body), kind)
  }
  assert.ok(!('tags' in WIRE) && !('mentions' in WIRE))
})

test('location: clearing sends null, coordinates outside the range are dropped', () => {
  assert.deepEqual(buildPatch('IMAGE', draft({ location: 'Erbil' }), draft({ location: '  ' })), { locationName: null })
  assert.deepEqual(safeGeo(36.19, 44.01), { lat: 36.19, lng: 44.01 })
  assert.deepEqual(safeGeo(90, -180), { lat: 90, lng: -180 })
  for (const [a, b] of [[91, 0], [-90.1, 0], [0, 180.5], [0, -181], [NaN, 1], [null, 1], ['x', 1], [1, undefined]]) assert.equal(safeGeo(a, b), null, `${a},${b}`)
  assert.deepEqual(safeGeo('36.5', '44.5'), { lat: 36.5, lng: 44.5 })
})

test('cover: the server URL as is, only from a finished upload; COVER_INVALID is friendly and retryable', () => {
  const url = 'https://cdn.example/m/abc/original.jpg?sig=1'
  assert.equal(coverUrlFrom({ status: 'READY', renditions: [{ label: 'w400', url: 'x' }, { label: 'original', url }] }), url)
  assert.equal(coverUrlFrom({ url }), url)
  assert.equal(coverUrlFrom({ status: 'FAILED_MODERATION', url }), null)
  assert.equal(coverUrlFrom({ status: 'PROCESSING', url }), null)
  assert.equal(coverUrlFrom({ status: 'READY' }), null)
  assert.equal(mapEditError({ status: 400, code: 'COVER_INVALID' }).kind, 'coverInvalid')
  assert.equal(failureKey({ kind: 'coverInvalid' }), 'post.coverInvalid')
})

test('403, 409 and 429 on /layout and /settings map like PATCH', () => {
  assert.equal(mapEditError({ status: 403 }).kind, 'forbidden')
  assert.equal(mapEditError({ status: 409, code: 'VERSION_CONFLICT' }).kind, 'conflict')
  assert.equal(mapEditError({ status: 429 }).kind, 'rate')
})
