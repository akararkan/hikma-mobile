/* "Who can find me by my number": three radio rows (everyone / mutual / nobody). Used by the contacts explainer and Settings. */
import React from 'react'
import { ListRow, RowGroup } from '@/shared/ui'
import { DISCOVERABLE, type Discoverable } from '../api/meApi'
import { useOnboardingText } from '../lib/useOnboardingText'

export function DiscoverableChoice({ value, onChange, disabled }: { value: Discoverable; onChange: (v: Discoverable) => void; disabled?: boolean }) {
  const { t: tr } = useOnboardingText()
  return (
    <RowGroup>
      {DISCOVERABLE.map(v => (
        <ListRow
          key={v}
          title={tr(`onb.contacts.discover.${v}`)}
          subtitle={tr(`onb.contacts.discover.${v}Hint`)}
          accessory={{ kind: 'radio', checked: value === v }}
          onPress={() => onChange(v)}
          disabled={disabled}
        />
      ))}
    </RowGroup>
  )
}
