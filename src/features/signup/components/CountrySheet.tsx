/* The country picker: Iraq first, then A to Z; search by name, "+964" or the two-letter code. */
import React from 'react'
import { View } from 'react-native'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { flagOf } from '@/shared/lib/dialCodes.js'
import { Icon, SearchField, Sheet, Text, Touchable } from '@/shared/ui'
import { filterCountries, type Country } from '../lib/phone'
import { useSignupText } from '../lib/useSignupText'

export function CountrySheet({ visible, onClose, rows, selected, onSelect }: {
  visible: boolean
  onClose: () => void
  rows: readonly Country[]
  selected: string
  onSelect: (iso2: string) => void
}) {
  const t = useTheme()
  const { t: tr } = useSignupText()
  const [q, setQ] = React.useState('')
  // eslint-disable-next-line react-hooks/set-state-in-effect -- clears the search each time the sheet closes (deps: visible)
  React.useEffect(() => { if (!visible) setQ('') }, [visible])
  const shown = React.useMemo(() => filterCountries(rows, q), [rows, q])

  return (
    <Sheet visible={visible} onClose={onClose} title={tr('signup.phone.countryTitle')} maxHeightRatio={0.88}>
      <View style={{ paddingHorizontal: t.layout.screenPadding, paddingTop: space.md, paddingBottom: space.sm }}>
        <SearchField value={q} onChangeText={setQ} placeholder={tr('signup.phone.countrySearch')} />
      </View>
      {shown.length === 0 ? (
        <Text variant="callout" tone="muted" align="center" style={{ padding: space.xxl }}>{tr('signup.phone.countryNone')}</Text>
      ) : shown.map(row => (
        <Touchable
          key={row.iso2}
          onPress={() => onSelect(row.iso2)}
          feedback="tint"
          noAutoHitSlop
          accessibilityRole="button"
          accessibilityState={{ selected: row.iso2 === selected }}
          accessibilityLabel={`${row.name}, +${row.dial}`}
          style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 48, paddingHorizontal: t.layout.screenPadding, paddingVertical: space.md }}
        >
          <Text variant="body">{flagOf(row.iso2)}</Text>
          <Text variant="body" align="ui" style={{ flex: 1 }} numberOfLines={1}>{row.name}</Text>
          <Text variant="callout" tone="muted">{`\u2066+${row.dial}\u2069`}</Text>
          {row.iso2 === selected ? <Icon name="check" size={18} color={t.colors.accentInk} /> : null}
        </Touchable>
      ))}
    </Sheet>
  )
}
