/* =========================================================
   A date + time chooser on the installed native picker
   (@react-native-community/datetimepicker).

   iOS can pick both in one control; Android cannot (`datetime`
   is iOS-only there), so it offers two buttons that open the
   system date and time dialogs in turn. Used by "Schedule
   message" and by group events.
   ========================================================= */
import React from 'react'
import { Platform, StyleSheet, View } from 'react-native'
import DateTimePicker from '@react-native-community/datetimepicker'
import { space } from '@/shared/theme/tokens'
import { Button, Text } from '@/shared/ui'

export function whenLabel(d: Date | null | undefined): string {
  if (!d) return 'Not set'
  return d.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

export function DateTimeField({
  label, value, onChange, minimumDate, maximumDate,
}: {
  label: string
  value: Date
  onChange: (next: Date) => void
  minimumDate?: Date
  maximumDate?: Date
}) {
  const [androidMode, setAndroidMode] = React.useState<'date' | 'time' | null>(null)

  if (Platform.OS === 'ios') {
    return (
      <View style={styles.wrap}>
        <Text variant="footnote" tone="muted" align="ui">{label}</Text>
        <DateTimePicker
          value={value}
          mode="datetime"
          display="compact"
          minimumDate={minimumDate}
          maximumDate={maximumDate}
          onChange={(_e, d) => { if (d) onChange(d) }}
          accessibilityLabel={label}
        />
      </View>
    )
  }

  return (
    <View style={styles.wrap}>
      <Text variant="footnote" tone="muted" align="ui">{`${label}: ${whenLabel(value)}`}</Text>
      <View style={styles.row}>
        <Button label="Date" icon="calendar" variant="secondary" size="sm" onPress={() => setAndroidMode('date')} />
        <Button label="Time" icon="clock" variant="secondary" size="sm" onPress={() => setAndroidMode('time')} />
      </View>
      {androidMode ? (
        <DateTimePicker
          value={value}
          mode={androidMode}
          minimumDate={androidMode === 'date' ? minimumDate : undefined}
          maximumDate={androidMode === 'date' ? maximumDate : undefined}
          onChange={(e, d) => {
            setAndroidMode(null)
            if (e.type !== 'set' || !d) return
            /* Keep the other half of the instant: picking a date keeps the chosen time, and vice versa. */
            const next = new Date(value)
            if (androidMode === 'date') next.setFullYear(d.getFullYear(), d.getMonth(), d.getDate())
            else next.setHours(d.getHours(), d.getMinutes(), 0, 0)
            onChange(next)
          }}
        />
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { gap: space.xs2 },
  row: { flexDirection: 'row', gap: space.sm },
})
