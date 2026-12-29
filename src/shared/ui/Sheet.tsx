/* =========================================================
   Sheet — the bottom sheet's long-standing API, now a thin
   wrapper over AppSheet (ui/AppSheet.tsx, create-flow brief §4).

   Roughly 270 call sites use `Sheet`, `ActionSheet`, `ConfirmSheet`
   and `useSheetState`; they keep working unchanged, and every one
   of them now gets the one real implementation — drag handle,
   keyboard lift, scroll handoff, back/scrim/Close dismissal,
   screen-reader support, reduced motion, the centred panel on wide
   screens, and the host pause for stories. New code should reach
   for `AppSheet` directly when it needs detents (`half`, `full`),
   a non-modal sheet or `onResult`.

   Mapping: `maxHeightRatio` caps the natural `fit` height; `bare`
   drops the handle and title bar; a missing `title` keeps the handle
   but draws no bar (the title is then screen-reader only).

   `useSheetState()` gives imperative openers so a long-press menu
   is one call instead of a piece of local state per screen.
   ========================================================= */
import React from 'react'
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { setback, space } from '@/shared/theme/tokens'
import { Text } from '@/shared/ui/Text'
import { Icon, type IconName } from '@/shared/ui/Icon'
import { fireHaptic } from '@/shared/ui/Touchable'
import { Button } from '@/shared/ui/Button'
import { ActionRow } from '@/shared/ui/ListRow'
import { DoubleRule } from '@/shared/ui/ornaments'
import { AppSheet } from '@/shared/ui/AppSheet'

export interface SheetProps {
  visible: boolean
  onClose: () => void
  title?: string
  subtitle?: string
  children?: React.ReactNode
  /** Cap the body height as a fraction of the screen; it scrolls past that. */
  maxHeightRatio?: number
  /** Hide the grabber and title bar — full-bleed content (media pickers). */
  bare?: boolean
  /** A persistent footer below the scrolling body. */
  footer?: React.ReactNode
  scrollable?: boolean
  contentStyle?: StyleProp<ViewStyle>
  /** Where screen-reader focus lands on open (default: the title). */
  initialFocusRef?: React.RefObject<View | null>
}

export function Sheet({
  visible, onClose, title, subtitle, children,
  maxHeightRatio = 0.9, bare = false, footer, scrollable = true, contentStyle, initialFocusRef,
}: SheetProps) {
  const { t: tr } = useTranslation()
  return (
    <AppSheet
      visible={visible}
      onClose={onClose}
      title={title ?? tr('sheet.defaultTitle')}
      hideTitle={!title}
      titleBar={!!title}
      subtitle={subtitle}
      bare={bare}
      maxHeightRatio={maxHeightRatio}
      footer={footer}
      scrollable={scrollable}
      contentStyle={contentStyle}
      initialFocusRef={initialFocusRef}
    >
      {children}
    </AppSheet>
  )
}

/* ---------------------------------------------------------
   ActionSheet — a menu of actions. The long-press surface for
   posts, messages, conversations, everything.
   --------------------------------------------------------- */

export interface SheetAction {
  label: string
  icon?: IconName
  onPress: () => void
  destructive?: boolean
  disabled?: boolean
  subtitle?: string
  /** Hide without removing the entry — keeps call sites declarative. */
  hidden?: boolean
}

export function ActionSheet({
  visible, onClose, title, subtitle, actions, cancelLabel = 'Cancel',
}: {
  visible: boolean
  onClose: () => void
  title?: string
  subtitle?: string
  actions: (SheetAction | null | false | undefined)[]
  cancelLabel?: string | null
}) {
  const t = useTheme()
  const list = actions.filter(Boolean).filter(a => !(a as SheetAction).hidden) as SheetAction[]
  return (
    <Sheet visible={visible} onClose={onClose} bare={!title} maxHeightRatio={0.8}>
      {title ? (
        <>
          <View style={{ paddingHorizontal: space.xl, paddingTop: space.xs, paddingBottom: space.sm2 }}>
            <Text variant="title3" serif weight="700" align="ui">{title}</Text>
            {subtitle ? <Text variant="footnote" tone="muted" align="ui" style={{ marginTop: space.xs }}>{subtitle}</Text> : null}
          </View>
          <DoubleRule />
        </>
      ) : null}
      <View style={{ paddingTop: title ? 4 : 6 }}>
        {list.map((a, i) => (
          <ActionRow
            key={i}
            label={a.label}
            icon={a.icon}
            subtitle={a.subtitle}
            destructive={a.destructive}
            disabled={a.disabled}
            onPress={() => { onClose(); setTimeout(a.onPress, 90) }}
          />
        ))}
      </View>
      {cancelLabel ? (
        <View style={{ paddingHorizontal: space.lg, paddingTop: space.sm2, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.colors.separator, marginTop: space.xs2 }}>
          <Button label={cancelLabel} onPress={onClose} variant="secondary" block size="lg" />
        </View>
      ) : null}
    </Sheet>
  )
}

/* ---------------------------------------------------------
   ConfirmSheet — a destructive confirmation. Never an Alert:
   Alert cannot carry the "this cannot be undone" body copy
   the moderation and deletion flows require.
   --------------------------------------------------------- */

export function ConfirmSheet({
  visible, onClose, title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel',
  destructive = false, loading = false, onConfirm, icon, initialFocus,
}: {
  visible: boolean
  onClose: () => void
  title: string
  message?: string
  confirmLabel?: string
  cancelLabel?: string
  destructive?: boolean
  loading?: boolean
  onConfirm: () => void
  icon?: IconName
  /** 'cancel': screen-reader focus opens on Cancel, so a destructive confirm is never one stray double-tap away. */
  initialFocus?: 'cancel'
}) {
  const t = useTheme()
  const cancelRef = React.useRef<View>(null)
  return (
    <Sheet visible={visible} onClose={onClose} bare scrollable={false} maxHeightRatio={0.6} initialFocusRef={initialFocus === 'cancel' ? cancelRef : undefined}>
      <View style={{ padding: space.xxl, paddingTop: space.sm2, alignItems: 'center', gap: space.sm }}>
        {/* Setback tile, not a circle — faces are the one round thing. */}
        <View
          style={{
            width: 54, height: 54, marginBottom: space.xs2,
            ...setback(t.shape.card), borderCurve: 'continuous',
            backgroundColor: destructive ? t.colors.dangerSoft : t.colors.accentSoft,
            alignItems: 'center', justifyContent: 'center',
          }}
        >
          <Icon name={icon ?? (destructive ? 'warning' : 'info')} size={25} color={destructive ? t.colors.danger : t.colors.accent} />
        </View>
        <Text variant="title3" serif weight="700" align="center">{title}</Text>
        {message ? <Text variant="callout" tone="muted" align="center" style={{ maxWidth: 330 }}>{message}</Text> : null}
        <View style={{ flexDirection: 'row', gap: space.sm2, marginTop: space.lg2, alignSelf: 'stretch' }}>
          <View ref={cancelRef} collapsable={false} style={{ flex: 1 }}>
            <Button label={cancelLabel} onPress={onClose} variant="secondary" size="lg" block />
          </View>
          <Button
            label={confirmLabel}
            onPress={() => { fireHaptic(destructive ? 'warning' : 'success'); onConfirm() }}
            variant={destructive ? 'danger' : 'primary'}
            size="lg"
            loading={loading}
            style={{ flex: 1 }}
          />
        </View>
      </View>
    </Sheet>
  )
}

/* ---------------------------------------------------------
   useSheetState — the two lines of state every sheet needs,
   with a payload slot so a long-press can carry its subject.
   --------------------------------------------------------- */

export function useSheetState<T = void>() {
  const [payload, setPayload] = React.useState<T | null>(null)
  const [visible, setVisible] = React.useState(false)
  /* `open` is typed loosely on purpose: a payload-less sheet is almost always
     wired straight to `onPress`, and a strict `(p?: void) => void` is not
     assignable to RN's `(e: GestureResponderEvent) => void`. The payload stays
     properly typed where it matters, on the way out. */
  const open = React.useCallback((p?: any) => {
    /* A press event is not a payload — passing `open` as a handler must not
       park the synthetic event where the sheet expects its subject. */
    const value = p && typeof p === 'object' && 'nativeEvent' in p ? null : (p ?? null)
    setPayload(value as T | null)
    setVisible(true)
  }, [])
  const close = React.useCallback(() => setVisible(false), [])
  return { visible, payload, open, close }
}
