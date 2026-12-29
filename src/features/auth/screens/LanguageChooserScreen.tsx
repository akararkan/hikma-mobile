/* =========================================================
   First-run language chooser (localization brief §3.2).

   Shown at the signed-out door, before any other screen, until the user presses Continue once on this device.

   · Each language is named in its OWN script, never by a flag: English · العربية · کوردی (سۆرانی). The line
     under it is the same name in the interface language, so a reader who knows only one script can still tell
     the rows apart.
   · A tap APPLIES at once: the whole screen re-renders in that language and direction (the app mirrors without
     a restart — src/app/_layout.tsx), so the user sees the result before committing to it.
   · The device language is pre-selected. A device set to plain "Kurdish" does not say which Kurdish, so nothing
     is pre-selected and Continue waits for a tap.
   · The selected row is a radio with a drawn mark and an accent edge (shape, not colour alone); the row carries
     the role and the checked state, and a speech-language hint for its own-script name.

   The choice is a device fact (i18n/languageChoice.ts). It is not written to an account here: there is none yet.
   ========================================================= */
import React from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Button, ListRow, RowGroup, Text } from '@/shared/ui'
import { BrandBand } from '@/shared/ui/brand/BrandBand'
import { LOCALES, SUPPORTED, matchLocale } from '@/shared/i18n/core/locales'
import type { LocaleCode } from '@/shared/i18n/core/locales'
import {
  deviceKurdishIsAmbiguous, deviceLanguageTags, setLanguageChoice, useLanguageChoice,
} from '@/shared/i18n/languageChoice'

/** What the chooser shows as selected before any tap: the earlier tap, else the device language, else — when the
 *  device does not say (plain `ku`) — nothing; English only when the device speaks none of the three. */
function initialSelection(choice: LocaleCode | null): LocaleCode | null {
  if (choice) return choice
  for (const tag of deviceLanguageTags()) {
    const hit = matchLocale(tag)
    if (hit) return hit
  }
  return deviceKurdishIsAmbiguous() ? null : 'en'
}

export default function LanguageChooserScreen() {
  const t = useTheme()
  const { t: tr } = useTranslation()
  const insets = useSafeAreaInsets()
  const { choice } = useLanguageChoice()
  const [selected, setSelected] = React.useState<LocaleCode | null>(() => initialSelection(choice))

  const pick = (code: LocaleCode) => {
    setSelected(code)
    setLanguageChoice(code)           // applies now; the chooser stays until Continue
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: t.colors.bg }}
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.huge }]}
      showsVerticalScrollIndicator={false}
    >
      <BrandBand caption={tr('language.chooser.title')} />

      <View style={styles.column}>
        <View accessibilityRole="radiogroup" accessibilityLabel={tr('language.chooser.listLabel')}>
          <RowGroup inset={0} style={styles.group}>
            {SUPPORTED.map(code => {
              const info = LOCALES[code]
              const translated = tr(`language.name.${code}`)
              return (
                <ListRow
                  key={code}
                  title={info.nativeName}
                  subtitle={translated === info.nativeName ? undefined : translated}
                  accessory={{ kind: 'radio', checked: selected === code }}
                  accessibilityLanguage={info.bcp47}
                  onPress={() => pick(code)}
                  minHeight={60}
                />
              )
            })}
          </RowGroup>
        </View>

        <Button
          label={tr('language.chooser.continue')}
          onPress={() => { if (selected) setLanguageChoice(selected, { confirm: true }) }}
          variant="primary"
          size="lg"
          block
          disabled={!selected}
          style={{ marginTop: space.xxl }}
        />

        <Text variant="footnote" tone="muted" align="center" style={{ marginTop: space.lg }}>
          {tr('language.chooser.hint')}
        </Text>
      </View>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  /* Same shape as the sign-in screen: a full-bleed brand band, then one capped column. */
  content: { flexGrow: 1 },
  column: { width: '100%', maxWidth: 420, alignSelf: 'center', paddingHorizontal: space.xxl, paddingTop: 28 },
  /* RowGroup's card carries the screen gutter; inside the column the gutter is already paid. */
  group: { marginHorizontal: 0 },
})
