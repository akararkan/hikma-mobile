// Push device locale (contract §4). Run: npm run test:notifications
import test from 'node:test'
import assert from 'node:assert/strict'
import { toServerLocale } from '../deviceLocale.ts'

test('app languages map straight through; regional tags and unknown languages fall back sensibly', () => {
  for (const l of ['en', 'ar', 'ckb', 'kmr']) assert.equal(toServerLocale(l), l)
  assert.equal(toServerLocale('ar-IQ'), 'ar'); assert.equal(toServerLocale('en_US'), 'en'); assert.equal(toServerLocale('CKB'), 'ckb')
  assert.equal(toServerLocale('tr'), 'en'); assert.equal(toServerLocale(''), 'en'); assert.equal(toServerLocale(null), 'en'); assert.equal(toServerLocale(undefined), 'en')
})
