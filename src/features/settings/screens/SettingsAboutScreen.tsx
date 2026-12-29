/* =========================================================
   About.

   The version row is what the person is running (copy-on-press for a
   support message); "Check for updates" asks the version policy
   (docs/update). Updates are decided by ONE gate, the update feature's
   host mounted in the root layout; this screen no longer reads
   `/app/config` or opens any address a server sent.
   ========================================================= */
import React from 'react'
import { View } from 'react-native'
import { useRouter } from 'expo-router'
import * as Clipboard from '@/shared/device/clipboard'
import { Image } from 'expo-image'
import { API_BASE } from '@/shared/api'
import { APP_ENDONYMS, APP_NAME } from '@/shared/lib/brand'
import { CLIENT_VERSION, CLIENT_BUILD } from '@/shared/lib/version.js'
import { CheckForUpdatesRow } from '@/features/update'
import { useUpdateText } from '@/features/update/lib/useUpdateText'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import {
  GroupFooter, GroupLabel, Header, ListRow, RowGroup,
  Screen, ScreenScroll, Text, Wordmark, toast,
} from '@/shared/ui'

export default function AboutScreen() {
  const t = useTheme()
  const router = useRouter()
  const { t: tx } = useUpdateText()

  const versionLine = `${CLIENT_VERSION}${CLIENT_BUILD ? ` (${CLIENT_BUILD})` : ''}`

  return (
    <Screen background="sunken">
      <Header back title="About" />
      <ScreenScroll>
        <View style={{ alignItems: 'center', paddingVertical: 30, gap: space.xs2 }}>
          {/* THE MARK, not a monogram. This plate used to hold the three
              letters of the old name; a ten-letter one crushes to nothing at
              68pt, so it carries the app's own icon — which means it follows
              the brand automatically the day assets/images/icon.png changes. */}
          <View
            style={{
              width: 68, height: 68, borderRadius: 20,
              backgroundColor: t.colors.surface,
              borderWidth: t.rule.course,
              borderColor: t.colors.border,
              overflow: 'hidden',
            }}
          >
            <Image
              source={require('../../../../assets/images/icon.png')}
              style={{ width: 68, height: 68 }}
              contentFit="contain"
              accessibilityLabel={APP_NAME}
            />
          </View>
          <Wordmark size={19} style={{ marginTop: space.sm2 }} />
          <Text variant="footnote" tone="muted" align="center">{APP_ENDONYMS.join('  ·  ')}</Text>
          <Text variant="footnote" tone="muted" align="center">
            A place for Islamic research, questions and community.
          </Text>
        </View>

        <GroupLabel>This app</GroupLabel>
        <RowGroup>
          <ListRow
            title={CLIENT_BUILD ? tx('update.aboutVersion', { version: CLIENT_VERSION, build: CLIENT_BUILD }) : tx('update.aboutVersionNoBuild', { version: CLIENT_VERSION })}
            icon="info"
            iconTone="neutral"
            onPress={async () => {
              await Clipboard.setStringAsync(`Nibras ${versionLine} · ${API_BASE}`)
              toast.ok('Version details copied')
            }}
          />
          {/* docs/update 4.4: runs the manual check; four answers (up to date, found, found while snoozed, failed). */}
          <CheckForUpdatesRow />
        </RowGroup>
        <GroupFooter>Long-press the version row to copy it into a support message.</GroupFooter>

        <GroupLabel>Legal</GroupLabel>
        <RowGroup>
          <ListRow
            title="Terms, privacy & guidelines"
            icon="book"
            iconTone="neutral"
            accessory={{ kind: 'chevron' }}
            onPress={() => router.push('/settings/policies')}
          />
        </RowGroup>

        <GroupFooter>
          Connected to {API_BASE.replace(/^https?:\/\//, '')}
        </GroupFooter>
      </ScreenScroll>
    </Screen>
  )
}
