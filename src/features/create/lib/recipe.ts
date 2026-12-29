/* =========================================================
   recipe — a JSON-safe description of a multipart upload, so a reel or story
   publish can be PERSISTED in the upload queue and resumed after the app was
   killed.

   The screens already build a `FormData` (the part ORDER is a server contract —
   see ReelDraft.buildFormData). The recipe captures exactly those parts, file
   parts as {uri, name, type}, and `toFormData` rebuilds them in the same order.

   Pure: no React Native import. The FormData constructor is passed in, so the
   rebuild is testable with a fake. ERASABLE TypeScript (no enums).
   ========================================================= */

export interface TextPart { name: string; value: string }
export interface FilePart { name: string; file: { uri: string; name: string; type: string } }
export type RecipePart = TextPart | FilePart

export type ResumeEndpoint = 'REEL' | 'STORY'

export interface ResumeRecipe {
  v: 1
  endpoint: ResumeEndpoint
  parts: RecipePart[]
  /** Work after the create call that must also survive a kill (a story poll). */
  after?: { poll?: { question: string; optionA: string; optionB: string } | null }
  /** A story photo may go through the by-id image pipeline first; the multipart parts are the fallback. */
  tryImageById?: { visibility: string; text?: string; lifetimeHours: number } | null
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)

export const isFilePart = (p: RecipePart): p is FilePart => isObj((p as FilePart).file)

/** Read the parts out of a React Native `FormData` (or anything shaped like it). Entries that cannot be persisted are dropped. */
export function partsFromFormData(fd: unknown): RecipePart[] {
  const out: RecipePart[] = []
  const f = fd as { getParts?: () => unknown[]; _parts?: unknown[] } | null
  let raw: unknown[] = []
  try { raw = typeof f?.getParts === 'function' ? f.getParts() : (Array.isArray(f?._parts) ? f!._parts! : []) } catch { raw = [] }
  for (const entry of raw) {
    // RN getParts(): { fieldName, string } | { fieldName, uri, name, type, headers }
    if (isObj(entry) && typeof entry.fieldName === 'string') {
      if (typeof entry.string === 'string') out.push({ name: entry.fieldName, value: entry.string })
      else if (typeof entry.uri === 'string') {
        out.push({ name: entry.fieldName, file: { uri: entry.uri, name: String(entry.name ?? 'file'), type: String(entry.type ?? 'application/octet-stream') } })
      }
      continue
    }
    // legacy _parts: [name, value]
    if (Array.isArray(entry) && typeof entry[0] === 'string') {
      const v = entry[1]
      if (typeof v === 'string') out.push({ name: entry[0], value: v })
      else if (isObj(v) && typeof v.uri === 'string') {
        out.push({ name: entry[0], file: { uri: v.uri, name: String(v.name ?? 'file'), type: String(v.type ?? 'application/octet-stream') } })
      }
    }
  }
  return out
}

/** A recipe is only persistable when every file lives on this device (a file:// uri), and it still carries a media part. */
export function isPersistable(recipe: ResumeRecipe | null | undefined): boolean {
  if (!recipe || recipe.v !== 1 || !Array.isArray(recipe.parts) || !recipe.parts.length) return false
  const files = recipe.parts.filter(isFilePart)
  if (!files.length) return false
  return files.every(p => /^(file|content|ph|assets-library):/i.test(p.file.uri))
}

/** The local files a resume needs — checked before anything is sent. */
export function recipeFileUris(recipe: ResumeRecipe): string[] {
  return recipe.parts.filter(isFilePart).map(p => p.file.uri)
}

/** Rebuild the multipart body in the ORIGINAL order. `FormDataCtor` is the global FormData on a device. */
export function toFormData<T extends { append(name: string, value: unknown): void }>(recipe: ResumeRecipe, FormDataCtor: new () => T): T {
  const fd = new FormDataCtor()
  for (const p of recipe.parts) fd.append(p.name, isFilePart(p) ? { uri: p.file.uri, name: p.file.name, type: p.file.type } : p.value)
  return fd
}

/** Tolerant parse of a persisted payload value. */
export function readRecipe(x: unknown): ResumeRecipe | null {
  if (!isObj(x) || x.v !== 1 || (x.endpoint !== 'REEL' && x.endpoint !== 'STORY') || !Array.isArray(x.parts)) return null
  const parts: RecipePart[] = []
  for (const p of x.parts) {
    if (!isObj(p) || typeof p.name !== 'string') continue
    if (typeof p.value === 'string') parts.push({ name: p.name, value: p.value })
    else if (isObj(p.file) && typeof p.file.uri === 'string') {
      parts.push({ name: p.name, file: { uri: p.file.uri, name: String(p.file.name ?? 'file'), type: String(p.file.type ?? 'application/octet-stream') } })
    }
  }
  const r: ResumeRecipe = { v: 1, endpoint: x.endpoint, parts }
  if (isObj(x.after) && isObj(x.after.poll)) {
    const q = x.after.poll
    if (typeof q.question === 'string' && typeof q.optionA === 'string' && typeof q.optionB === 'string') r.after = { poll: { question: q.question, optionA: q.optionA, optionB: q.optionB } }
  }
  if (isObj(x.tryImageById) && typeof x.tryImageById.visibility === 'string') {
    r.tryImageById = {
      visibility: x.tryImageById.visibility, text: typeof x.tryImageById.text === 'string' ? x.tryImageById.text : undefined,
      lifetimeHours: Number(x.tryImageById.lifetimeHours) || 24,
    }
  }
  return r
}
