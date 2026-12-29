/* =========================================================
   Discovery.

   How people can find you, and your QR code. Contacts moved to
   their own screen (settings/contacts): the old button that hashed
   the address book ON THE PHONE and uploaded the hashes is gone, and
   nothing here reads contacts any more. "Contacts" below opens the
   consent screen (status, who can find me by my number, tell me when
   people I know join, find people again, disconnect and delete).

   The QR code deliberately encodes the WEB link, not a deep
   link: whoever scans it is usually a stranger without the app,
   and a bare `ikamobileapp://` code is inert on their phone.
   `qrWebLink` returns null when no web origin is configured,
   and a missing QR beats one that scans to nothing.
   ========================================================= */
import React from 'react'
import * as Clipboard from '@/shared/device/clipboard'
import { useRouter } from 'expo-router'
import { api, errorText } from '@/shared/api'
import { qrAppLink, qrWebLink } from '@/features/profiles/services/qrToken.js'
import { useAsync, useAction } from '@/shared/hooks/useAsync'
import { useOnboardingText } from '@/features/signup/lib/useOnboardingText'
import { useOwnerText } from '@/features/guest/lib/useOwnerText'
import {
  GroupFooter, GroupLabel, Header, ListRow,
  RowGroup, Screen, ScreenScroll, toast,
} from '@/shared/ui'

export default function DiscoverySettings() {
  const router = useRouter()
  const { t: tr } = useOnboardingText()
  const ot = useOwnerText()

  const block = useAsync<any>(() => api.settings.discovery.get(), { deps: [] })
  const qr = useAsync<any>(() => api.settings.discovery.qr(), { deps: [] })

  const write = async (patch: Record<string, boolean>) => {
    const previous = block.data
    block.setData((prev: any) => ({ ...(prev || {}), ...patch }))
    try {
      /* PUT is merge-style — only what changed goes on the wire. */
      const fresh = await api.settings.discovery.update(patch)
      if (fresh && typeof fresh === 'object') block.setData(fresh)
    } catch (e) {
      block.setData(previous ?? null)
      toast.error(errorText(e, 'Could not change that setting.'))
    }
  }

  const rotate = useAction(async () => {
    await api.settings.discovery.rotateQr()
    await qr.reload()
    toast.ok('Your code was replaced — the old one no longer works')
  }, { onError: e => toast.error(errorText(e, 'Could not replace your code.')) })

  const d = block.data || {}
  const token = qr.data?.opaqueToken
  const webLink = token ? qrWebLink(token) : null
  const appLink = token ? qrAppLink(token) : null

  return (
    <Screen background="sunken">
      <Header back title="Discovery & contacts" />
      <ScreenScroll refreshing={block.refreshing} onRefresh={() => { void block.refresh(); void qr.refresh() }}>
        <GroupLabel>How people can find you</GroupLabel>
        <RowGroup>
          <ListRow
            title="By username"
            subtitle="Anyone who knows your @handle"
            icon="at"
            iconTone="accent"
            accessory={{ kind: 'switch', value: d.byUsername !== false, onValueChange: v => void write({ byUsername: v }) }}
          />
          {/* One control for this, not two: the choice (everyone / people I also know / nobody) lives on the Contacts screen. */}
          <ListRow
            title="By phone number"
            subtitle={tr('onb.contacts.discover.title')}
            icon="phone"
            iconTone="neutral"
            accessory={{ kind: 'chevron' }}
            onPress={() => router.push('/settings/contacts')}
          />
          <ListRow
            title="By email address"
            icon="mail"
            iconTone="neutral"
            accessory={{ kind: 'switch', value: !!d.byEmail, onValueChange: v => void write({ byEmail: v }) }}
          />
          <ListRow
            title="By QR code"
            subtitle="People who scan the code below"
            icon="qr"
            iconTone="neutral"
            accessory={{ kind: 'switch', value: d.byQr !== false, onValueChange: v => void write({ byQr: v }) }}
          />
          {/* Search engines and people who aren't signed in now live together in Privacy (guest mode, BRIEF 5.2): one switch, one rule. */}
          <ListRow
            title={ot('search.row')}
            icon="globe"
            iconTone="neutral"
            accessory={{ kind: 'chevron' }}
            onPress={() => router.push('/settings/privacy')}
          />
        </RowGroup>
        <GroupFooter>
          Turning something off here does not hide you from people who already
          follow you — use Privacy for that.
        </GroupFooter>

        <GroupLabel>Your code</GroupLabel>
        <RowGroup>
          <ListRow
            title="Show my QR code"
            subtitle="Let someone add you by scanning"
            icon="qr"
            iconTone="accent"
            accessory={{ kind: 'chevron' }}
            onPress={() => router.push('/settings/qr')}
          />
          <ListRow
            title="Scan a code"
            icon="scan"
            iconTone="accent"
            accessory={{ kind: 'chevron' }}
            onPress={() => router.push('/settings/scan')}
          />
          {webLink || appLink ? (
            <ListRow
              title="Copy my link"
              icon="link"
              iconTone="neutral"
              onPress={async () => {
                await Clipboard.setStringAsync(webLink || appLink!)
                toast.ok('Link copied')
              }}
            />
          ) : null}
          <ListRow
            title="Replace my code"
            subtitle="The current one stops working immediately"
            icon="refresh"
            iconTone="warning"
            disabled={rotate.pending}
            onPress={() => void rotate.run()}
          />
        </RowGroup>
        {!webLink && appLink ? (
          <GroupFooter>
            Your link opens Nibras directly. Anyone without the app installed will need
            to install it first.
          </GroupFooter>
        ) : null}

        <GroupLabel>{tr('onb.settings.contacts.title')}</GroupLabel>
        <RowGroup>
          <ListRow
            title={tr('onb.settings.contacts.row')}
            subtitle={tr('onb.settings.contacts.rowSubtitle')}
            icon="contacts"
            iconTone="accent"
            accessory={{ kind: 'chevron' }}
            onPress={() => router.push('/settings/contacts')}
          />
        </RowGroup>
      </ScreenScroll>

    </Screen>
  )
}
