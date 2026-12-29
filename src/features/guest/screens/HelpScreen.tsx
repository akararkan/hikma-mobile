/* =========================================================
   Help (/help): the pages a person can read without an account
   and where to report something without one. The report form is
   a web page ({WEB_ORIGIN}/help/report, decision D7): the row opens
   it in the phone's browser; the app never calls the report endpoint.
   ========================================================= */
import React from 'react'
import { useRouter, type Href } from 'expo-router'
import { GroupLabel, Header, ListRow, RowGroup, Screen, ScreenScroll, Text } from '@/shared/ui'
import { useAuth } from '@/shared/session/AuthContext'
import { useGuestText } from '../lib/useGuestText'
import { openReportForm } from '../lib/openReportForm'
import { space } from '@/shared/theme/tokens'
import { View } from 'react-native'

export default function HelpScreen() {
  const { t } = useGuestText()
  const router = useRouter()
  const { signedIn } = useAuth()
  const go = (href: string) => () => router.push(href as Href)
  return (
    <Screen background="sunken">
      <Header back title={t('help.title')} />
      <ScreenScroll>
        <RowGroup>
          <ListRow title={t('help.about')} icon="info" accessory={{ kind: 'chevron' }} onPress={go('/settings/about')} />
          <ListRow title={t('help.terms')} icon="file" accessory={{ kind: 'chevron' }} onPress={go('/policies/terms')} />
          <ListRow title={t('help.privacy')} icon="shield" accessory={{ kind: 'chevron' }} onPress={go('/policies/privacy')} />
          <ListRow title={t('help.guidelines')} icon="book" accessory={{ kind: 'chevron' }} onPress={go('/policies/guidelines')} />
        </RowGroup>
        <GroupLabel>{t('help.report.title')}</GroupLabel>
        <View style={{ paddingHorizontal: space.md2 }}>
          <Text variant="callout" tone="muted" align="ui">{t('help.report.body')}</Text>
        </View>
        <RowGroup>
          <ListRow title={t('help.report.open')} icon="flag" accessory={{ kind: 'chevron' }} onPress={() => { void openReportForm(null, t('help.report.openFailed')) }} />
        </RowGroup>
        {signedIn ? null : (
          <RowGroup>
            <ListRow title={t('help.signin')} icon="person" accessory={{ kind: 'chevron' }} onPress={go('/(auth)/sign-in')} />
          </RowGroup>
        )}
      </ScreenScroll>
    </Screen>
  )
}
