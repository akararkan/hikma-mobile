// imageOrientation.ts — camera mirroring and EXIF orientation rules. Pure logic, no camera or image library.
// Rule set: "work like the phone's own camera".
//   back camera : preview NOT mirrored, saved photo NOT mirrored
//   front camera: preview MIRRORED (like a mirror), saved photo NOT mirrored by default (as other people see you)
//                 optional user setting "Save selfies as previewed" saves it mirrored

export type Facing = 'front' | 'back';

/** Does the live preview look like a mirror? Front camera only. */
export function previewMirrored(facing: Facing): boolean {
  return facing === 'front';
}

/**
 * Decide whether the captured file must be flipped horizontally.
 * `libraryMirrored` = what your camera library really returns for this camera (find it with the test card in Phase 0).
 * `saveMirrored`    = the user's setting "Save selfies as previewed" (front camera only).
 */
export function planCapture(input: { facing: Facing; libraryMirrored: boolean; saveMirrored: boolean }): { flipHorizontal: boolean } {
  const wanted = input.facing === 'front' ? input.saveMirrored : false;
  return { flipHorizontal: input.libraryMirrored !== wanted };
}

// ── EXIF orientation (values 1 to 8) ──
/** Operations that turn the stored pixels into the upright picture: flip left-right FIRST, then rotate clockwise. */
export interface Ops { readonly flipH: boolean; readonly rotate: 0 | 90 | 180 | 270 }
const TABLE: Record<number, Ops> = {
  1: { flipH: false, rotate: 0 },
  2: { flipH: true, rotate: 0 },
  3: { flipH: false, rotate: 180 },
  4: { flipH: true, rotate: 180 },     // = flip top-bottom
  5: { flipH: true, rotate: 270 },     // = transpose
  6: { flipH: false, rotate: 90 },
  7: { flipH: true, rotate: 90 },      // = transverse
  8: { flipH: false, rotate: 270 },
};
const IDENTITY: Ops = TABLE[1]!;
/** Unknown, missing or out-of-range values mean "already upright". */
export function exifToOps(orientation: number | null | undefined): Ops {
  if (typeof orientation !== 'number' || !Number.isInteger(orientation)) return IDENTITY;
  return TABLE[orientation] ?? IDENTITY;
}
/** Orientations 2, 4, 5, 7 contain a mirror: this is what makes a picture look "reversed". */
export function isMirroredExif(orientation: number | null | undefined): boolean {
  return exifToOps(orientation).flipH;
}
export function needsNormalizing(orientation: number | null | undefined): boolean {
  const o = exifToOps(orientation);
  return o.flipH || o.rotate !== 0;
}
/** Size after the operations (90 and 270 swap width and height). */
export function transformedSize(width: number, height: number, ops: Ops): { width: number; height: number } {
  return ops.rotate === 90 || ops.rotate === 270 ? { width: height, height: width } : { width, height };
}
/** Actions in the order image-manipulator style libraries need them (flip first, then rotate). */
export type Action = { flip: 'horizontal' } | { rotate: 90 | 180 | 270 };
export function toActions(ops: Ops): Action[] {
  const out: Action[] = [];
  if (ops.flipH) out.push({ flip: 'horizontal' });
  if (ops.rotate !== 0) out.push({ rotate: ops.rotate });
  return out;
}
