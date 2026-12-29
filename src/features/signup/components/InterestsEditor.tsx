/* =========================================================
   The topic picker: used by step 7 and by Settings "What I want to see".

   Chips for the topics the server lists (labels and icons are the
   app's own, lib/onboardingStrings.ts). Pick 3 to 10. Below, a
   COLLAPSED "Anything you'd like to see less of?" holds the same
   topics (minus the ones picked) for the optional "less of" list.

   Accessibility: every chip is a button whose state is "selected"
   (Chip announces it); the count line is a live region so a screen
   reader hears "3 topics chosen" or "Pick 2 more" as it changes.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { INTEREST_RULES } from '@nibras/signup-core'
import { space } from '@/shared/theme/tokens'
import { Chip, Icon, Text, Touchable } from '@/shared/ui'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { stillNeeded, toggleLess, toggleMore, type Picks } from '../lib/interestsLogic'
import { TOPICS, isTopicId } from '../lib/onboardingStrings'
import { useOnboardingText } from '../lib/useOnboardingText'

export function InterestsEditor({ topics, picks, onChange, disabled }: {
  topics: readonly { id: string }[]
  picks: Picks
  onChange: (p: Picks) => void
  disabled?: boolean
}) {
  const t = useTheme()
  const { t: tr, tn, topic } = useOnboardingText()
  const [lessOpen, setLessOpen] = React.useState(() => picks.less.length > 0)

  const needed = stillNeeded(picks)
  const count = picks.more.length >= INTEREST_RULES.min
    ? tn('onb.interests.chosen', picks.more.length)
    : picks.more.length > 0 ? `${tn('onb.interests.chosen', picks.more.length)} · ${tn('onb.interests.needMore', needed)}` : tn('onb.interests.needMore', needed)
  const lessChoices = topics.filter(x => !picks.more.includes(x.id))

  return (
    <View style={styles.wrap}>
      <View accessibilityLiveRegion="polite" accessible accessibilityLabel={count}>
        <Text variant="footnote" tone="muted" align="ui">{count}</Text>
      </View>

      <View accessibilityRole="list" accessibilityLabel={tr('onb.interests.groupLabel')} style={styles.grid}>
        {topics.map(x => (
          <Chip
            key={x.id}
            label={topic(x.id)}
            icon={isTopicId(x.id) ? TOPICS[x.id].icon : undefined}
            selected={picks.more.includes(x.id)}
            onPress={disabled ? undefined : () => onChange(toggleMore(picks, x.id))}
            accessibilityLabel={picks.more.includes(x.id) ? tr('onb.interests.selectedA11y', { label: topic(x.id) }) : topic(x.id)}
          />
        ))}
      </View>

      <Touchable
        onPress={() => setLessOpen(o => !o)}
        feedback="dim"
        accessibilityRole="button"
        accessibilityState={{ expanded: lessOpen }}
        accessibilityLabel={tr('onb.interests.lessTitle')}
        style={styles.disclosure}
      >
        <View style={styles.disclosureText}>
          <Text variant="bodyStrong" align="ui">{tr('onb.interests.lessTitle')}</Text>
          {picks.less.length > 0 ? <Text variant="footnote" tone="muted" align="ui">{tn('onb.interests.lessChosen', picks.less.length)}</Text> : null}
        </View>
        <Icon name={lessOpen ? 'up' : 'down'} size={18} color={t.colors.textMuted} />
      </Touchable>

      {lessOpen ? (
        <View style={styles.wrap}>
          <Text variant="footnote" tone="muted" align="ui">{tr('onb.interests.lessHint')}</Text>
          <View accessibilityRole="list" accessibilityLabel={tr('onb.interests.lessGroupLabel')} style={styles.grid}>
            {lessChoices.map(x => (
              <Chip
                key={x.id}
                label={topic(x.id)}
                selected={picks.less.includes(x.id)}
                onPress={disabled ? undefined : () => onChange(toggleLess(picks, x.id))}
                accessibilityLabel={picks.less.includes(x.id) ? tr('onb.interests.lessSelectedA11y', { label: topic(x.id) }) : topic(x.id)}
              />
            ))}
          </View>
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { gap: space.md },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  disclosure: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm, minHeight: 48 },
  disclosureText: { flex: 1 },
})
