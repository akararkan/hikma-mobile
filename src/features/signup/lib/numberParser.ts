/* =========================================================
   The phone-number parser the sign-up screens and the contact
   upload use: libphonenumber-js (approved 2026-12-29) behind
   signup-core's NumberParser, with the built-in parser as the
   fallback if the library ever throws.

   Metadata: 'libphonenumber-js/mobile' (~100 KB JSON) is the
   smallest set that knows MOBILE vs FIXED_LINE_OR_MOBILE. 'min'
   has no type data (every number would read as "not a mobile")
   and 'max' adds ~56 KB of landline patterns we do not need
   (the adapter keeps Iraqi landlines as "not a mobile" itself).
   Pure JavaScript, so it runs on Hermes and needs no native rebuild.
   ========================================================= */
import { parsePhoneNumberFromString } from 'libphonenumber-js/mobile'
import { libphoneNumberParser, type NumberParser } from '@nibras/signup-core'

export const appNumberParser: NumberParser = libphoneNumberParser({ parsePhoneNumberFromString })
