/* =========================================================
   ProfileLinks — the public links and contacts under the bio (owner,
   2026-12-26: a profile is a name, a bio, and links and contacts). Each is a
   round chip with its icon; a tap opens the site, writes the email, calls
   the number, or copies what the app can't open safely
   (lib/profileLinks.ts decides which). Private rows never show here.
   ========================================================= */
import React from 'react'
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import * as WebBrowser from '@/shared/device/web-browser'
import * as Clipboard from '@/shared/device/clipboard'
import * as Linking from '@/shared/device/linking'
import { space } from '@/shared/theme/tokens'
import { Chip, fireHaptic, toast } from '@/shared/ui'
import { profileLinkItems, type Action, type ContactIn, type LinkIn } from '@/features/profiles/lib/profileLinks'

async function run(action: Action) {
  try {
    if (action.kind === 'browser') await WebBrowser.openBrowserAsync(action.url)
    else if (action.kind === 'open') await Linking.openURL(action.url)
    else { await Clipboard.setStringAsync(action.text); fireHaptic('success'); toast.ok('Copied') }
  } catch {
    toast.error('Could not open that.')
  }
}

export function ProfileLinks({ links, contacts, style }: {
  links?: LinkIn[] | null
  contacts?: ContactIn[] | null
  style?: StyleProp<ViewStyle>
}) {
  const items = React.useMemo(() => profileLinkItems(links, contacts), [links, contacts])
  if (!items.length) return null
  return (
    <View style={[styles.row, style]} accessibilityRole="list">
      {items.map(item => (
        <Chip
          key={item.key}
          label={item.label}
          icon={item.icon}
          size="sm"
          tone="accent"
          quiet
          onPress={() => { void run(item.action) }}
          accessibilityLabel={item.a11y}
        />
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs2 },
})
