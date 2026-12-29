/* =========================================================
   The moderation domain's own surface.

   The author-facing pieces (ModerationBadge, ModerationNotice,
   ModerationRefusalNotice, useHeldWatch, reportHref) live in
   src/features/moderation/components/Moderation.tsx and are re-exported here
   so a screen never has to know which half of the contract a
   given piece belongs to.
   ========================================================= */
export { RedactedText } from '@/features/moderation/components/RedactedText'
export { ScoreBar, type ScoreBarProps } from '@/features/moderation/components/ScoreBar'
export { CooldownButton, type CooldownButtonProps } from '@/features/moderation/components/CooldownButton'
export { ModerationSystemRow, MODERATION_NOTIF_HREF, type ModerationSystemRowProps } from '@/features/moderation/components/ModerationSystemRow'
export {
  StaffRefusal, StaffGateLoading,
  MOD_CONSOLE_ROLES, MOD_ANALYTICS_ROLES, MOD_MODEL_ROLES, MOD_ADMIN_ROLES,
} from '@/features/moderation/components/StaffGate'
export { withStepUpAction, isCancelled } from '@/features/moderation/components/stepUp'
export {
  OutcomePill, REPORT_TARGET_NOUNS, targetNoun, reasonLabel, outcomeTone,
} from '@/features/moderation/components/ReportBits'
export {
  Mono, MonoChip, Pill, StatusPill, VerdictPill, VersionStatusPill,
  Tile, MetaRow, ErrorStrip, WarningBanner, Panel, HealthDot,
  fmtDate, fmtDateTime, fmtMs, fmtDeadline,
} from '@/features/moderation/components/parts'

export {
  ModerationBadge, ModerationNotice, ModerationRefusalNotice, useHeldWatch, reportHref,
  type HeldState, type ReportTarget,
} from '@/features/moderation/components/Moderation'
