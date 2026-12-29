// libphoneParser.ts — the libphonenumber-backed NumberParser (docs/signup/BRIEF.md section 1 and contacts.libphone.test.ts).
// This file imports NOTHING from the library, so signup-core (and its generated web copy) stay dependency-free and testable: the app passes the
// library in (`libphoneNumberParser({ parsePhoneNumberFromString })`, from 'libphonenumber-js/mobile'). Rules, as in the brief:
//   - only valid numbers; "mobile" = type MOBILE or FIXED_LINE_OR_MOBILE (US/CA numbers are the second kind and are kept);
//   - plain numbers only: digits, spaces, dots, dashes, parentheses and a leading "+" (text around a number and extensions are refused, like the built-in parser);
//   - the built-in parser is the fallback: if the library throws, its answer is used, so a bad metadata build never blocks sign-up;
//   - the mobile metadata set has no landline patterns, so a number the library rejects but the built-in parser knows as an Iraqi landline stays
//     { mobile: false } (the screens say "not a mobile number" and the upload counts it as a landline). The built-in parser never says
//     mobile:false for anything else, so this fallback can never let an invalid number through as a mobile.
// Nothing here logs or returns a number anywhere but to the caller.
import type { NumberParser, ParsedNumber } from './contacts.js';
import { parseNumber as builtinParse } from './phoneParser.js';

/** The part of libphonenumber-js this adapter uses (structural, so any metadata build — min, mobile, max — fits). */
export interface LibphoneModule {
  // the library types the country as its own CountryCode union, so it is `any` here (the adapter always passes an upper-case ISO string)
  parsePhoneNumberFromString(text: string, defaultCountry?: any): LibphoneNumber | undefined;
}
export interface LibphoneNumber {
  readonly number: string;
  readonly ext?: string | undefined;
  isValid(): boolean;
  getType(): string | undefined;
}

/** Digits (ASCII, Arabic-Indic, Persian), separators and "+" only. The library alone would also pull a number out of surrounding text. */
const PLAIN = /^[\s\u00A0\d\u0660-\u0669\u06F0-\u06F9+().-]+$/u;

export function libphoneNumberParser(lib: LibphoneModule, fallback: NumberParser = builtinParse): NumberParser {
  return (raw: string, region: string): ParsedNumber | null => {
    try {
      if (!PLAIN.test(raw)) return null;
      const p = lib.parsePhoneNumberFromString(raw, region.trim().toUpperCase());
      if (!p || p.ext || !p.isValid()) {
        const b = fallback(raw, region);
        return b !== null && !b.mobile ? b : null;
      }
      const t = p.getType();
      return { e164: p.number, mobile: t === 'MOBILE' || t === 'FIXED_LINE_OR_MOBILE' };
    } catch {
      return fallback(raw, region);
    }
  };
}
