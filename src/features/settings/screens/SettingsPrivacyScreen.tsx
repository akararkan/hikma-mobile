/* =========================================================
   Privacy.

   The backend resolves visibility from a map of 23 FieldKeys,
   and `PUT /settings/privacy/{field}` answers with the FULL
   refreshed map. That response is the point: the resolver can
   change other fields as a consequence of the one you set
   (CUSTOM without a list is not CUSTOM), so the screen adopts
   the returned map wholesale rather than patching the one row
   it touched.

   CUSTOM is offered only when the account has at least one
   list. Offering it otherwise produces a setting that reads as
   "custom" and behaves as "nobody", which is the worst
   possible answer to a privacy question.
   ========================================================= */
import React from 'react'
import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { api, errorText } from '@/shared/api'
import { PRIVACY_GROUPS, VISIBILITY_LABELS, VISIBILITY_LEVELS } from '@/features/settings/services/settings.js'
import { useAsync } from '@/shared/hooks/useAsync'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { applyOptimistic, ownerSwitchView, switchPatch, tapIgnored, type GuestSwitchKey } from '@/features/guest/lib/ownerSwitches'
import { useOwnerText } from '@/features/guest/lib/useOwnerText'
import {
  ActionSheet, ConfirmSheet, ErrorState, GroupFooter, GroupLabel, Header, ListRow, RowGroup,
  Screen, ScreenScroll, SkeletonList, useSheetState, toast,
} from '@/shared/ui'

export default function PrivacySettings() {
  const t = useTheme()
  const router = useRouter()

  const map = useAsync<Record<string, string>>(() => api.settings.privacy.map(), { deps: [] })
  const lists = useAsync<any[]>(() => api.settings.privacy.lists.all(), { deps: [] })
  const keywords = useAsync<any[]>(() => api.settings.privacy.keywords.all(), { deps: [] })
  const blocks = useAsync<any>(() => api.settings.blocks.list({ page: 0, size: 1 }), { deps: [] })
  const muted = useAsync<string[]>(() => api.settings.privacy.muted.ids(), { deps: [] })
  /* Private account (backend docs/privacy/PRIVATE_ACCOUNTS.md §3). An older server
     404s → null, and the whole Account group stays hidden. */
  const account = useAsync<import('@/features/profiles/types/gateway').AccountPrivacySettings | null>(
    () => api.users.accountPrivacy().catch((e: any) => {
      if (e?.status === 404 || e?.status === 405 || e?.httpStatus === 404 || e?.httpStatus === 405) return null
      throw e
    }),
    { deps: [] },
  )
  /* Guest mode (docs/guest/BRIEF.md 5.2): who can see my public profile and posts without signing in, and search engines.
     Read and written through /settings/discovery (PUT is partial: one key per tap); optimistic, put back on a failure. */
  const ot = useOwnerText()
  const guest = useAsync<any>(() => api.settings.discovery.get(), { deps: [] })
  const guestView = ownerSwitchView(guest.data, account.loading ? undefined : account.data?.accountPrivacy === 'PRIVATE')
  const writeGuest = async (key: GuestSwitchKey) => {
    if (!guest.data || account.loading || tapIgnored(key, guestView)) return
    const patch = switchPatch(key, !(key === 'guestVisible' ? guestView.guestOn : guestView.searchOn))
    const previous = guest.data
    guest.setData(applyOptimistic(previous, patch))
    try {
      const fresh = await api.settings.discovery.update(patch)
      if (fresh && typeof fresh === 'object') guest.setData(fresh)
    } catch (e) {
      guest.setData(previous)
      toast.error(errorText(e, ot('saveError')))
    }
  }
  const confirmPrivate = useSheetState<'PRIVATE' | 'PUBLIC'>()
  const [savingAccount, setSavingAccount] = React.useState(false)

  const picker = useSheetState<{ field: string; label: string }>()
  const [saving, setSaving] = React.useState<string | null>(null)

  const hasLists = (lists.data?.length ?? 0) > 0

  const setField = async (field: string, visibility: string) => {
    setSaving(field)
    const previous = map.data
    /* Optimistic, because a visibility tap should register instantly — the
       authoritative map replaces it a moment later either way. */
    map.setData(prev => (prev ? { ...prev, [field]: visibility } : prev))
    try {
      const fresh = await api.settings.privacy.setField(field, visibility)
      if (fresh && typeof fresh === 'object') map.setData(fresh as any)
    } catch (e) {
      map.setData(previous ?? null)
      toast.error(errorText(e, 'Could not change that setting.'))
    } finally {
      setSaving(null)
    }
  }

  const setPrivacy = async (accountPrivacy: 'PRIVATE' | 'PUBLIC', autoApproveOnPublic?: boolean) => {
    const previous = account.data
    if (!previous) return
    setSavingAccount(true)
    account.setData({ ...previous, accountPrivacy, autoApproveOnPublic: autoApproveOnPublic ?? previous.autoApproveOnPublic })
    try {
      const fresh = await api.users.setAccountPrivacy({ accountPrivacy, autoApproveOnPublic: autoApproveOnPublic ?? previous.autoApproveOnPublic })
      account.setData(fresh)
      if (fresh?.approvedOnSwitch) toast.ok(`${fresh.approvedOnSwitch} follow request${fresh.approvedOnSwitch === 1 ? '' : 's'} approved`)
      else toast.ok(accountPrivacy === 'PRIVATE' ? 'Your account is private' : 'Your account is public')
    } catch (e) {
      account.setData(previous)
      toast.error(errorText(e, 'Could not change that setting.'))
    } finally {
      setSavingAccount(false)
    }
  }

  if (map.loading) {
    return (
      <Screen background="sunken">
        <Header back title="Privacy" />
        <SkeletonList count={9} />
      </Screen>
    )
  }

  if (map.error) {
    return (
      <Screen background="sunken">
        <Header back title="Privacy" />
        <ErrorState error={map.error} onRetry={map.reload} />
      </Screen>
    )
  }

  const current = map.data || {}

  return (
    <Screen background="sunken">
      <Header back title="Privacy" />
      <ScreenScroll refreshing={map.refreshing} onRefresh={map.refresh}>
        {account.data ? (
          <>
            <GroupLabel>Account</GroupLabel>
            <RowGroup>
              <ListRow
                title="Private account"
                subtitle="Only people you approve see your posts, reels and stories"
                icon="lock"
                iconTone="accent"
                disabled={savingAccount}
                accessory={{
                  kind: 'switch',
                  value: account.data.accountPrivacy === 'PRIVATE',
                  disabled: savingAccount,
                  onValueChange: v => confirmPrivate.open(v ? 'PRIVATE' : 'PUBLIC'),
                }}
              />
              {account.data.accountPrivacy === 'PRIVATE' ? (
                <ListRow
                  title="Approve requests if I go public"
                  subtitle="Everyone waiting becomes a follower when you switch back"
                  icon="personAdd"
                  iconTone="neutral"
                  disabled={savingAccount}
                  accessory={{
                    kind: 'switch',
                    value: account.data.autoApproveOnPublic,
                    disabled: savingAccount,
                    onValueChange: v => { void setPrivacy('PRIVATE', v) },
                  }}
                />
              ) : null}
              <ListRow
                title="Follow requests"
                subtitle="People waiting for you to approve them"
                icon="people"
                iconTone="neutral"
                accessory={{ kind: 'value', text: String(account.data.pendingRequests ?? 0) }}
                onPress={() => router.push('/settings/privacy/follow-requests')}
              />
            </RowGroup>
            <GroupFooter>
              Research papers and questions stay public. Your name, photo, bio and
              counts are always visible, so people can find you and ask to follow.
            </GroupFooter>
          </>
        ) : null}

        <GroupLabel>{ot('group.title')}</GroupLabel>
        <RowGroup>
          {guest.data ? (
            <>
              <ListRow
                title={ot('guest.title')}
                subtitle={ot('guest.subtitle')}
                icon="globe"
                iconTone="accent"
                disabled={guestView.guestDisabled || account.loading}
                accessory={{ kind: 'switch', value: guestView.guestOn, disabled: guestView.guestDisabled || account.loading, onValueChange: () => { void writeGuest('guestVisible') } }}
              />
              <ListRow
                title={ot('search.title')}
                subtitle={ot('search.subtitle')}
                icon="search"
                iconTone="neutral"
                disabled={guestView.searchDisabled || account.loading}
                accessory={{ kind: 'switch', value: guestView.searchOn, disabled: guestView.searchDisabled || account.loading, onValueChange: () => { void writeGuest('searchIndexable') } }}
              />
            </>
          ) : guest.error ? (
            <ListRow title={ot('loadError')} icon="refresh" iconTone="warning" onPress={() => void guest.reload()} />
          ) : (
            <SkeletonList count={2} />
          )}
        </RowGroup>
        {guest.data ? (
          <GroupFooter>
            {guestView.note === 'private' ? ot('private.note') : guestView.note === 'needsGuest' ? ot('search.needsGuest') : ot('timing')}
          </GroupFooter>
        ) : null}

        {PRIVACY_GROUPS.map(group => (
          <View key={group.label}>
            <GroupLabel>{group.label}</GroupLabel>
            <RowGroup inset={t.layout.screenPadding}>
              {(group.keys as string[][]).map(([key, label]) => (
                <ListRow
                  key={key}
                  title={label}
                  disabled={saving === key}
                  accessory={{
                    kind: 'value',
                    text: (VISIBILITY_LABELS as Record<string, string>)[current[key]] ?? 'Everyone',
                  }}
                  onPress={() => picker.open({ field: key, label })}
                />
              ))}
            </RowGroup>
          </View>
        ))}

        <GroupLabel>Lists</GroupLabel>
        <RowGroup>
          <ListRow
            title="Custom lists"
            subtitle="Group people so a setting can apply to just them"
            icon="people"
            iconTone="accent"
            accessory={{ kind: 'value', text: hasLists ? `${lists.data!.length}` : 'None' }}
            onPress={() => router.push('/settings/privacy/lists')}
          />
        </RowGroup>
        {!hasLists ? (
          <GroupFooter>
            Create a list to unlock the “Custom lists” option above.
          </GroupFooter>
        ) : null}

        <GroupLabel>Filtering</GroupLabel>
        <RowGroup>
          <ListRow
            title="Hidden keywords"
            subtitle="Posts and comments containing these are hidden from you"
            icon="eyeOff"
            iconTone="warning"
            accessory={{ kind: 'value', text: String(keywords.data?.length ?? 0) }}
            onPress={() => router.push('/settings/privacy/keywords')}
          />
          <ListRow
            title="Activity sharing"
            subtitle="Who sees your likes, comments and shares in their feed"
            icon="people"
            iconTone="neutral"
            onPress={() => router.push('/settings/privacy/activity-sharing')}
          />
          <ListRow
            title="Search & history"
            subtitle="Saved searches, personalization and appearing in search"
            icon="search"
            iconTone="neutral"
            onPress={() => router.push('/settings/privacy/search')}
          />
          <ListRow
            title="Muted accounts"
            subtitle="You still follow them; you just stop seeing them"
            icon="mutedBell"
            iconTone="neutral"
            accessory={{ kind: 'value', text: String(muted.data?.length ?? 0) }}
            onPress={() => router.push('/settings/privacy/muted')}
          />
          <ListRow
            title="Restricted accounts"
            subtitle="They can still follow you; their comments stay hidden"
            icon="eyeOff"
            iconTone="warning"
            accessory={{ kind: 'chevron' }}
            onPress={() => router.push('/settings/privacy/restricted')}
          />
          <ListRow
            title="Blocked accounts"
            subtitle="They can't see you, message you, or find you"
            icon="block"
            iconTone="danger"
            accessory={{ kind: 'value', text: String((blocks.data as any)?.total ?? 0) }}
            onPress={() => router.push('/settings/privacy/blocked')}
          />
        </RowGroup>
        <GroupFooter>
          Blocking is mutual and silent: the other person is never told, and
          neither of you appears in the other&apos;s search results.
        </GroupFooter>
      </ScreenScroll>

      <ConfirmSheet
        visible={confirmPrivate.visible}
        onClose={confirmPrivate.close}
        title={confirmPrivate.payload === 'PRIVATE' ? 'Make your account private?' : 'Make your account public?'}
        message={confirmPrivate.payload === 'PRIVATE'
          ? 'Your current followers stay. New people have to ask, and only approved followers see your posts, reels and stories.'
          : account.data?.autoApproveOnPublic
            ? 'Anyone can follow you and see your posts. People waiting for approval become followers now.'
            : 'Anyone can follow you and see your posts. Pending requests stay until you answer them.'}
        confirmLabel={confirmPrivate.payload === 'PRIVATE' ? 'Make private' : 'Make public'}
        icon={confirmPrivate.payload === 'PRIVATE' ? 'lock' : 'globe'}
        loading={savingAccount}
        onConfirm={() => { const next = confirmPrivate.payload; confirmPrivate.close(); if (next) void setPrivacy(next) }}
      />

      <ActionSheet
        visible={picker.visible}
        onClose={picker.close}
        title={picker.payload?.label}
        subtitle="Who can see this?"
        actions={VISIBILITY_LEVELS.map((level: string) => ({
          label: (VISIBILITY_LABELS as Record<string, string>)[level] ?? level,
          icon: level === 'ONLY_ME' ? 'lock' as const
            : level === 'EVERYONE' ? 'globe' as const
              : level === 'CLOSE_FRIENDS' ? 'star' as const
                : 'people' as const,
          /* CUSTOM without a list resolves to nobody — do not offer a setting
             whose label and behaviour disagree. */
          hidden: level === 'CUSTOM' && !hasLists,
          subtitle: picker.payload && current[picker.payload.field] === level ? 'Current' : undefined,
          onPress: () => { if (picker.payload) void setField(picker.payload.field, level) },
        }))}
      />
    </Screen>
  )
}
