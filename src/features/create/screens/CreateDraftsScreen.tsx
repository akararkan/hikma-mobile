/* /create/drafts — saved drafts, newest first; missing media is marked, never a crash (spec §8 #30). */
import React from 'react'
import { ScrollView, StyleSheet } from 'react-native'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { space } from '@/shared/theme/tokens'
import { EmptyState, Header, ListRow, RowGroup, Screen, toast } from '@/shared/ui'
import { flow } from '../services/flow'
import { draftsStore } from '../services/draftsStore'
import { useAccountId } from '../hooks/usePublishQueue'
import { useDrafts } from '../hooks/useFlow'
import { hasMissing } from '../lib/drafts.ts'
import { routeFor } from '../lib/steps.ts'

export default function CreateDraftsScreen() {
  const { t: tr } = useTranslation()
  const router = useRouter()
  const accountId = useAccountId()
  const drafts = useDrafts()
  // Opening the list is the moment people look for a draft from another phone: pull (throttled) first.
  React.useEffect(() => { if (accountId) void draftsStore.pull(accountId) }, [accountId])
  // Files can vanish between sessions: check once when the list opens so the warning is accurate before a tap.
  React.useEffect(() => { if (accountId) drafts.forEach(d => { void draftsStore.verify(accountId, d.id) }) }, [accountId]) // eslint-disable-line react-hooks/exhaustive-deps

  /* Long-press deletes at once and offers Undo, which saves the same draft back (here and on the server). */
  const remove = (id: string) => {
    if (!accountId) return
    const draft = draftsStore.get(accountId, id)
    draftsStore.remove(accountId, id)
    toast.ok(tr('drafts.deleted'), draft ? { label: tr('drafts.undo'), onPress: () => draftsStore.save(accountId, draft) } : undefined)
  }

  const open = async (id: string) => {
    if (!accountId) return
    const ok = await flow.resume(accountId, id)
    if (!ok) { toast.warn(tr('create.another')); return }
    const d = flow.get()
    router.push(routeFor(d.kind ?? 'POST', d.step || 'pick') as never)
  }

  return (
    <Screen edges={['top']}>
      <Header title={tr('drafts.title')} back />
      <ScrollView contentContainerStyle={styles.pad}>
        {drafts.length === 0 ? <EmptyState icon="history" title={tr('drafts.empty')} /> : (
          <RowGroup>
            {drafts.map(d => (
              <ListRow
                key={d.id}
                title={d.data.caption.trim().slice(0, 60) || tr('drafts.untitled')}
                subtitle={hasMissing(d.data) ? tr('drafts.missing') : tr(`drafts.${d.kind.toLowerCase() as 'post' | 'reel' | 'story'}`)}
                icon={d.kind === 'REEL' ? 'reels' : d.kind === 'STORY' ? 'camera' : 'edit'} iconTone={hasMissing(d.data) ? 'danger' : 'accent'}
                accessory={{ kind: 'chevron' }} onPress={() => { void open(d.id) }}
                onLongPress={() => remove(d.id)}
              />
            ))}
          </RowGroup>
        )}
      </ScrollView>
    </Screen>
  )
}

const styles = StyleSheet.create({ pad: { padding: space.md } })
