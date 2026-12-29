/* =========================================================
   The guest settings sheet: language and appearance, nothing
   else (docs/guest/BRIEF.md 4.2, GUEST_SETTINGS = language, theme).

   Both are facts of THIS phone, so they are saved on the phone:
   the language through setLanguageChoice (confirm: true, so the
   first-run chooser never asks again) and the appearance through the
   theme's own setter. Opened from the corner of Reels, Explore and
   a profile. Nothing here needs an account.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { AppSheet, ListRow, RowGroup, Text } from '@/shared/ui'
import { SquareCorners, useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { LOCALES, SUPPORTED, matchLocale } from '@/shared/i18n/core/locales'
import type { LocaleCode } from '@/shared/i18n/core/locales'
import { deviceLanguageTags, setLanguageChoice, useLanguageChoice } from '@/shared/i18n/languageChoice'
import { saveGuestTheme, type GuestTheme } from '../lib/deviceStores'
import { useGuestText } from '../lib/useGuestText'
import { useOverlayHold } from '../hooks/useGateState'

const THEMES: readonly { value: GuestTheme; key: 'settings.theme.system' | 'settings.theme.light' | 'settings.theme.dark' }[] = [
  { value: 'SYSTEM', key: 'settings.theme.system' },
  { value: 'LIGHT', key: 'settings.theme.light' },
  { value: 'DARK', key: 'settings.theme.dark' },
]

function shownLanguage(choice: LocaleCode | null): LocaleCode | null {
  if (choice) return choice
  for (const tag of deviceLanguageTags()) { const hit = matchLocale(tag); if (hit) return hit }
  return 'en'
}

export function GuestSettingsSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { t } = useGuestText()
  const theme = useTheme()
  const { choice } = useLanguageChoice()
  useOverlayHold(visible)
  const picked = shownLanguage(choice)

  return (
    <SquareCorners>
      <AppSheet visible={visible} onClose={onClose} title={t('settings.title')} detents={['fit']}>
        <View style={styles.body}>
          <Text variant="footnote" tone="muted" weight="600" align="ui" style={styles.label}>{t('settings.language')}</Text>
          <View accessibilityRole="radiogroup" accessibilityLabel={t('settings.language')}>
            <RowGroup inset={0}>
              {SUPPORTED.map(code => (
                <ListRow
                  key={code}
                  title={LOCALES[code].nativeName}
                  accessory={{ kind: 'radio', checked: picked === code }}
                  accessibilityLanguage={LOCALES[code].bcp47}
                  onPress={() => setLanguageChoice(code, { confirm: true })}
                  minHeight={52}
                />
              ))}
            </RowGroup>
          </View>

          <Text variant="footnote" tone="muted" weight="600" align="ui" style={styles.label}>{t('settings.theme')}</Text>
          <View accessibilityRole="radiogroup" accessibilityLabel={t('settings.theme')}>
            <RowGroup inset={0}>
              {THEMES.map(o => (
                <ListRow
                  key={o.value}
                  title={t(o.key)}
                  accessory={{ kind: 'radio', checked: theme.themeChoice === o.value }}
                  onPress={() => { theme.setThemeChoice(o.value); saveGuestTheme(o.value) }}
                  minHeight={52}
                />
              ))}
            </RowGroup>
          </View>
          <Text variant="caption" tone="muted" align="ui" style={styles.note}>{t('settings.note')}</Text>
        </View>
      </AppSheet>
    </SquareCorners>
  )
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: space.xl, paddingBottom: space.lg, gap: space.xs },
  label: { marginTop: space.sm },
  note: { marginTop: space.md },
})
