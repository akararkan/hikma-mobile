/* =========================================================
   carouselRtl — which way does a horizontal pager's scroll offset run in RTL?

   EVIDENCE (react-native 0.86, read from node_modules, not guessed):

   · The app declares its direction on the ROOT view (`direction: t.dir`, UI-M-001),
     never through I18nManager. Fabric resolves that Yoga direction for every view
     and mounts it: Android → `view.layoutDirection = RTL`
     (SurfaceMountingManager.updateLayout), iOS → the scroll view and its content
     get `scaleX(-1)` (RCTScrollViewComponentView.updateLayoutMetrics).

   · iOS reports `contentOffset.x` FROM THE LEADING EDGE (the component mirrors it
     back: contentSize − container − x). Page 0 is at offset 0, as in LTR.

   · Android reports the RAW `getScrollX()`, measured from the LEFT edge. The
     leading (right-hand) edge is at scrollX = max: ReactHorizontalScrollView's own
     snap code converts "offsets are from the right edge in RTL layouts" with
     `targetOffset = maximumOffset − targetOffset`.
     So on Android RTL page i sits at physical x = (count − 1 − i) · pageWidth.

   · react-native-web follows the browser: in RTL `scrollLeft` is 0 at the start and
     negative toward the end; |x| from the leading edge, like iOS.

   Hence: mirrored = RTL && Android. Everything else reads the offset as-is.
   ERASABLE TypeScript (no enums) so node --test runs it.
   ========================================================= */
import { pageIndexFromOffset, pageOffsetForIndex } from './mediaLayout.ts'

export function carouselOffsetsMirrored(rtl: boolean, os: string): boolean {
  return !!rtl && os === 'android'
}

/** The logical page for a scroll offset reported by the ScrollView. `Math.abs` covers react-native-web's negative RTL scrollLeft. */
export function pageFromOffset(offsetX: number, pageWidth: number, count: number, mirrored: boolean): number {
  return pageIndexFromOffset(Math.abs(offsetX), pageWidth, count, mirrored)
}

/** The offset to pass to `scrollTo` to show logical page `index`. */
export function offsetForPage(index: number, pageWidth: number, count: number, mirrored: boolean): number {
  return pageOffsetForIndex(index, pageWidth, count, mirrored)
}
