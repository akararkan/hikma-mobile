/* The session id and the install id live in the OS keychain (the same store the refresh token uses), never in plain storage. */
import { secureStorage } from '@/shared/storage/storage.js'
import * as Crypto from '@/shared/device/crypto'
import { createSignupVault } from '../lib/resume.ts'

export const vault = createSignupVault(
  {
    get: key => secureStorage.getItem(key),
    set: (key, value) => secureStorage.setItem(key, value),
    remove: key => secureStorage.removeItem(key),
  },
  /* A random UUID without dashes plus a random tail: 48 characters, nothing about the hardware. */
  () => `${Crypto.randomUUID().replace(/-/g, '')}${Crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
)
