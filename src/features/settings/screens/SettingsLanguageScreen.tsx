/* =========================================================
   Language.

   One choice with two homes and a consequence the label does
   not carry:

   · it is saved ON THIS DEVICE (i18n/languageChoice.ts), which
     is what the app follows first — so the signed-out screens
     speak it too, and another device's choice cannot flip this
     one;
   · it is saved to the ACCOUNT (`appearance.language`), which is
     what a device with no choice of its own follows;
   · choosing Arabic or Kurdish flips the reading direction.

   The design system handles that without a reload. Every
   component uses logical properties and reads `dir` off the
   theme, so the layout mirrors the moment this is written.
   `I18nManager.forceRTL` is the OTHER kind of mirroring — it
   changes React Native's own flexbox resolution and only takes
   effect after a full restart, which would leave the tree half
   flipped if it were applied silently. So it is offered as an
   explicit, separate action that says a restart is needed,
   rather than being bundled into the language tap.

   The languages come from the registry (i18n/core/locales.ts)
   and are named in their OWN script, with the name in the
   interface language under it. This screen's own words are in
   the `language` namespace; the Arabic and Sorani there are
   drafts for a native proofreader.
   ========================================================= */
import React from 'react'
import { View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { api, errorText } from '@/shared/api'
import { useQueryClient } from '@tanstack/react-query'
import { useApiQuery } from '@/shared/query/hooks'
import { notifyPrefsChanged } from '@/shared/theme/prefs'
import { nativeRTL, useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { appNameFor } from '@/shared/lib/brand'
import { LOCALES, SUPPORTED, localeFromWire } from '@/shared/i18n/core/locales'
import type { LocaleCode } from '@/shared/i18n/core/locales'
import { getLanguageChoice, setLanguageChoice } from '@/shared/i18n/languageChoice'
import {
  Callout, ConfirmSheet, GroupFooter, GroupLabel, Header, ListRow, RowGroup,
  Screen, ScreenScroll, SkeletonList, useSheetState, toast,
} from '@/shared/ui'

export default function LanguageSettings() {
  const t = useTheme()
  const { t: tr } = useTranslation()
  const mirror = useSheetState<boolean>()
  const app = appNameFor(t.language)

  const qc = useQueryClient()
  const APPEARANCE_KEY = ['settings', 'appearance'] as const
  const block = useApiQuery<any>(APPEARANCE_KEY, () => api.settings.section('appearance'))
  /* Optimistic patch of the cached block — the query cache replaces the
     hand-rolled `setData` the old useAsync version used. */
  const patchCache = (fn: (prev: any) => any) =>
    qc.setQueryData(APPEARANCE_KEY, (prev: any) => fn(prev ?? null))
  const [saving, setSaving] = React.useState<LocaleCode | null>(null)

  const write = async (code: LocaleCode) => {
    const value = LOCALES[code].wire
    setSaving(code)
    const previous = block.data
    const previousChoice = getLanguageChoice()
    const previousLocale = localeFromWire(t.language) ?? 'en'
    patchCache(prev => ({ ...(prev || {}), language: value }))
    /* The device follows its own choice first, so the tap applies now — strings and direction together. */
    setLanguageChoice(code, { confirm: true })
    try {
      /* Merge patch — the appearance block carries theme, accent and density
         too, and a whole-block write here would stamp this screen's idea of
         all of them over the server's. */
      await api.settings.patchSection('appearance', { language: value })
      notifyPrefsChanged()
    } catch (e) {
      patchCache(() => previous ?? null)
      /* The account kept its old value, so this device goes back to what it was showing. */
      setLanguageChoice(previousChoice ?? previousLocale)
      toast.error(errorText(e, tr('language.settings.saveFailed')))
    } finally {
      setSaving(null)
    }
  }

  if (block.loading) {
    return (
      <Screen background="sunken">
        <Header back title={tr('language.settings.title')} />
        <SkeletonList count={4} />
      </Screen>
    )
  }

  /* The theme is the applied truth — the device's choice, else the account's. */
  const current: LocaleCode = localeFromWire(t.language) ?? 'en'
  const rtlChosen = LOCALES[current].dir === 'rtl'
  const nativeForced = nativeRTL.isForced()

  return (
    <Screen background="sunken">
      <Header back title={tr('language.settings.title')} />
      <ScreenScroll refreshing={block.refreshing} onRefresh={block.refresh}>
        <GroupLabel>{tr('language.settings.group')}</GroupLabel>
        <View accessibilityRole="radiogroup" accessibilityLabel={tr('language.settings.group')}>
          <RowGroup>
            {SUPPORTED.map(code => {
              const info = LOCALES[code]
              const translated = tr(`language.name.${code}`)
              const parts = [
                translated === info.nativeName ? null : translated,
                info.dir === 'rtl' ? tr('language.settings.rtl') : null,
              ].filter(Boolean)
              return (
                <ListRow
                  key={code}
                  title={info.nativeName}
                  subtitle={parts.length ? parts.join(' · ') : undefined}
                  disabled={!!saving}
                  accessory={{ kind: 'radio', checked: current === code }}
                  accessibilityLanguage={info.bcp47}
                  onPress={() => { if (current !== code) void write(code) }}
                />
              )
            })}
          </RowGroup>
        </View>
        <GroupFooter>{tr('language.settings.footer')}</GroupFooter>

        {rtlChosen ? (
          <View style={{ padding: t.layout.screenPadding, gap: space.md }}>
            <Callout tone="info" icon="language" title={tr('language.settings.rtlTitle')}>
              {tr('language.settings.rtlBody')}
            </Callout>

            {!nativeForced ? (
              <Callout
                tone="neutral"
                icon="devices"
                title={tr('language.settings.nativeOffTitle')}
                actionLabel={tr('language.settings.nativeOffAction')}
                onAction={() => mirror.open(true)}
              >
                {tr('language.settings.nativeOffBody', { app })}
              </Callout>
            ) : (
              <Callout
                tone="success"
                icon="check"
                title={tr('language.settings.nativeOnTitle')}
                actionLabel={tr('language.settings.nativeOnAction')}
                onAction={() => mirror.open(false)}
              >
                {tr('language.settings.nativeOnBody')}
              </Callout>
            )}
          </View>
        ) : nativeForced ? (
          <View style={{ padding: t.layout.screenPadding }}>
            <Callout
              tone="warning"
              icon="warning"
              title={tr('language.settings.nativeStaleTitle')}
              actionLabel={tr('language.settings.nativeOnAction')}
              onAction={() => mirror.open(false)}
            >
              {tr('language.settings.nativeStaleBody')}
            </Callout>
          </View>
        ) : null}

        {block.error ? (
          <View style={{ padding: t.layout.screenPadding }}>
            <Callout tone="warning" actionLabel={tr('common.retry')} onAction={block.reload}>
              {tr('language.settings.loadFailed')}
            </Callout>
          </View>
        ) : null}
      </ScreenScroll>

      <ConfirmSheet
        visible={mirror.visible}
        onClose={mirror.close}
        title={mirror.payload ? tr('language.settings.mirrorOnTitle') : tr('language.settings.mirrorOffTitle')}
        message={tr('language.settings.mirrorMessage', { app })}
        confirmLabel={tr('language.settings.apply')}
        icon="refresh"
        onConfirm={() => {
          const wanted = !!mirror.payload
          mirror.close()
          const needsReload = nativeRTL.force(wanted)
          toast.info(needsReload ? tr('language.settings.reopen', { app }) : tr('language.settings.alreadySet'))
        }}
      />
    </Screen>
  )
}
