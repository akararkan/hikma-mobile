/* =========================================================
   The nudge before posting (docs/moderation/BRIEF.md 4.2).

     This may hurt someone              title, 17 sp, semibold
     Do you want to change it?          body, 15 sp, muted
     [            Edit            ]     primary, navy, 48, full width
              Post anyway               plain text button, 48

   Never red, never says why, never a word. Two placements, one content:

     inline  (default) a card IN FLOW directly above a docked composer (comments, replies, answers). It rides with the
             keyboard because the composer does, nothing opens a new window, so the keyboard stays open and the typed
             text stays visible under it. It scrolls past 45% of the screen (200% text).
     sheet   the in-place AppSheet (`modal={false}`, no scrim) for forms with a Save button (bio, names, caption): drawn
             over the screen it belongs to, above the keyboard.

   Accessibility: an alert region, focus moves to the title, Edit is first in reading order, buttons are 48 dp, AA text.
   Reduce motion: no slide (the card appears at once; the sheet fades). RTL: start/end only.
   ========================================================= */
import React from 'react'
import { ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native'
import Animated, { FadeIn } from 'react-native-reanimated'
import { AppSheet } from '@/shared/ui/AppSheet'
import { Button, Text, Touchable } from '@/shared/ui'
import { focusOn } from '@/shared/theme/announce'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { radius, space } from '@/shared/theme/tokens'
import { useTextmodText } from '../hooks/useTextmodText'

export type NudgePlacement = 'inline' | 'sheet'

export interface NudgeSheetProps {
  visible: boolean
  /** Edit, the Close button, Android back and the screen-reader escape all mean Edit. */
  onEdit: () => void
  onPostAnyway: () => void
  placement?: NudgePlacement
}

export function NudgeSheet({ visible, onEdit, onPostAnyway, placement = 'inline' }: NudgeSheetProps) {
  const { t } = useTextmodText()
  if (placement === 'sheet') {
    return (
      <AppSheet
        visible={visible}
        onClose={onEdit}
        title={t('mod.nudgeTitle')}
        modal={false}
        handle={false}
        detents={['fit']}
        pauseHost={false}
        growOnKeyboard={false}
        scrollable
      >
        <NudgeBody onEdit={onEdit} onPostAnyway={onPostAnyway} showTitle={false} />
      </AppSheet>
    )
  }
  if (!visible) return null
  return <NudgeCard onEdit={onEdit} onPostAnyway={onPostAnyway} />
}

function NudgeCard({ onEdit, onPostAnyway }: { onEdit: () => void; onPostAnyway: () => void }) {
  const th = useTheme()
  const { height } = useWindowDimensions()
  const reduced = th.prefs.reducedMotion
  return (
    <Animated.View
      entering={reduced ? undefined : FadeIn.duration(th.ms(160))}
      style={[styles.card, { backgroundColor: th.colors.surfaceRaised, borderColor: th.colors.border }]}
    >
      <ScrollView style={{ maxHeight: Math.round(height * 0.45) }} keyboardShouldPersistTaps="always" bounces={false}>
        <NudgeBody onEdit={onEdit} onPostAnyway={onPostAnyway} showTitle />
      </ScrollView>
    </Animated.View>
  )
}

function NudgeBody({ onEdit, onPostAnyway, showTitle }: { onEdit: () => void; onPostAnyway: () => void; showTitle: boolean }) {
  const { t } = useTextmodText()
  const th = useTheme()
  const titleRef = React.useRef<View>(null)
  React.useEffect(() => {
    if (!showTitle) return
    const id = setTimeout(() => focusOn(titleRef.current), 120)
    return () => clearTimeout(id)
  }, [showTitle])
  return (
    <View accessibilityRole="alert" style={styles.body}>
      {showTitle ? (
        <View ref={titleRef} accessible accessibilityRole="header" accessibilityLabel={t('mod.nudgeTitle')}>
          <Text variant="headline" weight="600" align="ui">{t('mod.nudgeTitle')}</Text>
        </View>
      ) : null}
      <Text variant="callout" tone="secondary" align="ui" style={showTitle ? styles.bodyText : undefined}>{t('mod.nudgeBody')}</Text>
      <View style={styles.actions}>
        <Button label={t('mod.edit')} onPress={onEdit} variant="primary" size="lg" block />
        <Touchable
          onPress={onPostAnyway}
          feedback="dim"
          accessibilityRole="button"
          accessibilityLabel={t('mod.postAnyway')}
          style={styles.plain}
        >
          <Text variant="callout" weight="600" align="ui" style={{ color: th.colors.accentText }}>{t('mod.postAnyway')}</Text>
        </Touchable>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  card: { marginHorizontal: space.md, marginTop: space.sm, borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.card, overflow: 'hidden' },
  body: { paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.sm },
  bodyText: { marginTop: space.xxs },
  actions: { marginTop: space.md, gap: space.xs },
  /* 48 dp tap height, centred, full width: a plain text button. */
  plain: { minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.md },
})
