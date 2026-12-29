/** The language we tell the server to store for a new account (users.preferred_language is AR | CKB | EN; Kurmanji maps to CKB until the registry knows it). */
export function serverLocale(language: string | null | undefined): 'EN' | 'AR' | 'CKB' {
  const l = String(language || 'en').toLowerCase()
  if (l.startsWith('ar')) return 'AR'
  if (l.startsWith('ckb') || l.startsWith('kmr') || l === 'ku' || l.startsWith('ku-')) return 'CKB'
  return 'EN'
}
