/* =========================================================
   Group-chat member name colours (brief §15.3 `chat.member.palette`):
   a FIXED palette of 10 accessible hues WITHOUT yellow, picked by a stable
   hash of the member id so a person keeps their colour in every chat.
   Each entry has a light-ground and a dark-ground ink (4.5:1 on the
   received bubble — asserted in palette.test.mjs).
   ========================================================= */
export const MEMBER_PALETTE_LIGHT = [
  '#0B5CA8', '#B3261E', '#2E7D32', '#7B3FA0', '#0F766E',
  '#C2410C', '#9D174D', '#3D4F7A', '#1D6F42', '#6D28D9',
] as const
export const MEMBER_PALETTE_DARK = [
  '#7FB6F0', '#F2A19B', '#86D29A', '#C9A7EA', '#6FD3C8',
  '#F2A978', '#F0A3C4', '#AEBBDF', '#8BD3A8', '#B8A2F2',
] as const

/** FNV-1a — stable across runs and platforms, no Math.random. */
export function memberColorIndex(memberId: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < memberId.length; i++) { h ^= memberId.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0 }
  return h % MEMBER_PALETTE_LIGHT.length
}

export function memberColor(memberId: string, dark: boolean): string {
  const i = memberColorIndex(String(memberId))
  return (dark ? MEMBER_PALETTE_DARK : MEMBER_PALETTE_LIGHT)[i]
}
