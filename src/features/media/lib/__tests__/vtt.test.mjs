// WebVTT caption parsing. Run: node --test src/features/media/lib/
import test from 'node:test'
import assert from 'node:assert/strict'
import { parseVtt, cueAt, preferredTrack } from '../vtt.ts'

const VTT = `WEBVTT

NOTE a comment block is ignored

1
00:00:01.000 --> 00:00:03.500 align:center
<v Sara>Hello <i>world</i></v>

00:00:03.000 --> 00:00:05.000
Second &amp; overlapping

01:00:00.000 --> 01:00:02.250
An hour in`

test('parses cues, strips cue tags and decodes entities', () => {
  const cues = parseVtt(VTT)
  assert.equal(cues.length, 3)
  assert.deepEqual(cues[0], { start: 1, end: 3.5, text: 'Hello world' })
  assert.equal(cues[1].text, 'Second & overlapping')
  assert.equal(cues[2].start, 3600)
  assert.equal(cues[2].end, 3602.25)
})

test('tolerates CRLF and short mm:ss timestamps', () => {
  const cues = parseVtt('WEBVTT\r\n\r\n00:05.000 --> 00:06.000\r\nShort form\r\n')
  assert.deepEqual(cues, [{ start: 5, end: 6, text: 'Short form' }])
})

test('never keeps markup: a script-looking cue becomes its text only', () => {
  const cues = parseVtt('WEBVTT\n\n00:00:00.000 --> 00:00:01.000\n<script>alert(1)</script>ok')
  assert.equal(cues[0].text, 'alert(1)ok')
})

test('cueAt joins overlapping cues and is empty between cues', () => {
  const cues = parseVtt(VTT)
  assert.equal(cueAt(cues, 0.5), '')
  assert.equal(cueAt(cues, 2), 'Hello world')
  assert.equal(cueAt(cues, 3.2), 'Hello world\nSecond & overlapping')
  assert.equal(cueAt(cues, 4), 'Second & overlapping')
})

test('preferredTrack follows the reader language (KU → Sorani), else the first track', () => {
  const tracks = [{ language: 'en', label: 'English', url: 'e' }, { language: 'ckb', label: 'کوردی', url: 'k' }, { language: 'ar', label: 'العربية', url: 'a' }]
  assert.equal(preferredTrack(tracks, 'KU').language, 'ckb')
  assert.equal(preferredTrack(tracks, 'AR').language, 'ar')
  assert.equal(preferredTrack(tracks, 'EN').language, 'en')
  assert.equal(preferredTrack(tracks, 'fr').language, 'en')
  assert.equal(preferredTrack([], 'EN'), null)
})
