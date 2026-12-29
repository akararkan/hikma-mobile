/* =========================================================
   sliceImage — carries out a lib/slices.ts plan with expo-image-manipulator.

   Each slice is a NEW cached JPEG cropped from the ORIGINAL file (never from
   another slice), so nothing is re-compressed twice and the picture the author
   picked stays untouched in the gallery. Slices keep the order of the cut:
   top → bottom for a tall picture, start → end for a wide one (the manipulator
   crops in image space, and slot 0 is the start of the reading direction).
   ========================================================= */
import { ImageManipulator, SaveFormat } from '@/shared/device/image-manipulator'
import type { DraftItem } from '../lib/drafts.ts'
import type { SlicePlan } from '../lib/slices.ts'

const baseName = (name?: string): string => (name || 'picture').replace(/\.[^.]+$/, '')

export async function cutIntoSlices(item: DraftItem, plan: SlicePlan): Promise<DraftItem[]> {
  const out: DraftItem[] = []
  const stamp = Date.now().toString(36)
  for (const r of plan.rects) {
    const ctx = ImageManipulator.manipulate(item.uri)
    ctx.crop({ originX: r.originX, originY: r.originY, width: r.width, height: r.height })
    const img = await ctx.renderAsync()
    const saved = await img.saveAsync({ format: SaveFormat.JPEG, compress: 0.92 })
    out.push({
      id: `${stamp}-s${r.index}`,
      uri: saved.uri,
      mediaKind: 'IMAGE',
      width: saved.width,
      height: saved.height,
      name: `${baseName(item.name)}-${r.index + 1}.jpg`,
      mime: 'image/jpeg',
      // the description belongs to the picture as a whole: it rides on the first slide
      altText: r.index === 0 ? item.altText : undefined,
      fitMode: 'FIT',
      focal: { x: 0.5, y: 0.5 },
    })
  }
  return out
}
