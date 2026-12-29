/* Whether horizontal pagers report their scroll offset mirrored in the current layout direction.
   The evidence and the rule live in shared/lib/carouselRtl.ts. */
import { Platform } from 'react-native'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { carouselOffsetsMirrored } from '@/shared/lib/carouselRtl'

export function useCarouselMirrored(): boolean {
  return carouselOffsetsMirrored(useTheme().isRTL, Platform.OS)
}
