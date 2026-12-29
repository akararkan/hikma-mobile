/* =========================================================
   The design system's public surface.

   Screens import from '@/shared/ui' and nothing else. Keeping the
   individual files out of the import graph is what lets a
   primitive be split or renamed without touching 200 screens.
   ========================================================= */

export { Icon, DisclosureIcon, BackIcon, type IconName, type IconProps } from '@/shared/ui/Icon'

export {
  Text, Display, Title1, Title2, Title3, Headline, Body, BodyStrong,
  Callout as CalloutText, Subhead, Footnote, Caption, Micro, NumericText,
  setFontsReady, isArabicScript,
  type TextProps, type TextTone,
} from '@/shared/ui/Text'

export {
  BrickCourse, SealBand, GulMedallion, WarpRule, WeftDash, SelectionDiamond,
  Crenellation, SealRing, ZigguratCrown, DoubleRule, Selvedge,
} from '@/shared/ui/ornaments'

export {
  Touchable, TouchableRow, fireHaptic,
  type TouchableProps, type PressFeedback, type HapticKind,
} from '@/shared/ui/Touchable'

export { ExpandableCaption, type ExpandableCaptionProps } from '@/shared/ui/ExpandableCaption'

export {
  Button, IconButton,
  type ButtonProps, type ButtonVariant, type ButtonSize, type IconButtonProps,
} from '@/shared/ui/Button'

export {
  Card, Divider, SectionGap, Section, GroupLabel, GroupFooter, Callout,
  type CardProps, type SectionProps, type CalloutProps, type CalloutTone,
} from '@/shared/ui/Surface'

export { Avatar, AvatarStack, type AvatarProps, type AvatarSize, type StoryRing, type Presence } from '@/shared/ui/Avatar'

export { Wordmark, type WordmarkProps, type WordmarkTone, type WordmarkLang, type WordmarkOrigin } from '@/shared/ui/Wordmark'

export { Field, SearchField, type FieldProps, type SearchFieldProps } from '@/shared/ui/Field'

export {
  Chip, ChipRail, Badge, VerifiedMark, LiveTag, formatCount,
  type ChipProps, type ChipTone,
} from '@/shared/ui/Chip'

export {
  Skeleton, SkeletonRow, SkeletonCard, SkeletonList, Spinner,
  EmptyState, ErrorState, InlineError, ListFooter,
  type EmptyStateProps, type ErrorStateProps, type SkeletonProps,
} from '@/shared/ui/State'

export {
  ListRow, RowGroup, ActionRow,
  type ListRowProps, type RowAccessory,
} from '@/shared/ui/ListRow'

export {
  Sheet, ActionSheet, ConfirmSheet, useSheetState,
  type SheetProps, type SheetAction,
} from '@/shared/ui/Sheet'
export {
  AppSheet, useAppSheet, useAppSheetControls,
  type AppSheetProps, type AppSheetControls, type Detent,
} from '@/shared/ui/AppSheet'
export { SheetHostProvider, useSheetHostState, useSheetHost, type SheetHost } from '@/shared/ui/sheetHost'

export { ToastHost, showToast, toast, type ToastTone } from '@/shared/ui/Toast'

export {
  Screen, Header, SegmentedControl, ScreenScroll, ScreenFooter, useScreenInsets,
  type ScreenFooterProps, type ScreenProps, type HeaderProps, type HeaderAction, type SegmentedControlProps,
} from '@/shared/ui/Screen'

export { AsyncBoundary, type AsyncBoundaryProps } from '@/shared/ui/AsyncBoundary'
export { ReorderStrip, type ReorderTile, type ReorderStripProps } from '@/shared/ui/ReorderStrip'
