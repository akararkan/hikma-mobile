/* =========================================================
   useSuggestionActions — the sheets behind a suggestion card,
   ONE set per list (not one per card):

   · …  → Why am I seeing this? · Don't suggest again · Report · Block
   · Why → the reason in plain words (§5.5 "Explain it")
   · Block → the app's usual confirm, then the card leaves
   · Report → the app's usual report sheet (target USER)
   · The story ring → the existing story viewer for that one
     account. The first time, one line first: watching counts as
     a view, so they will see you watched (decision 6).
   ========================================================= */
import React from 'react'
import { useRouter } from 'expo-router'
import { api, errorText } from '@/shared/api'
import { storage } from '@/shared/storage/storage.js'
import { ActionSheet, ConfirmSheet, toast } from '@/shared/ui'
import { ReportSheet } from '@/features/profiles/components/ReportSheet'
import { whyText, type SuggestedAccount } from '../lib/suggestion'
import type { SuggestionList } from '../hooks/useSuggestionList'

export const STORY_HINT_KEY = 'nibras:suggested-story-hint-seen'

const TEXT = {
  why: 'Why am I seeing this?',
  never: "Don't suggest again",
  report: 'Report',
  block: 'Block',
  gotIt: 'Got it',
  blockTitle: (n: string) => `Block ${n}?`,
  blockBody: 'They will not be able to follow you or see your posts, and any follows between you are removed. Unblocking later does not bring those follows back.',
  blocked: (n: string) => `${n} is blocked`,
  storyTitle: 'Watch this story?',
  storyBody: 'They will see that you watched, like any story view.',
  watch: 'Watch',
}

export function useSuggestionActions(list: Pick<SuggestionList, 'dismiss' | 'remove'>) {
  const router = useRouter()
  const [menu, setMenu] = React.useState<SuggestedAccount | null>(null)
  const [why, setWhy] = React.useState<SuggestedAccount | null>(null)
  const [block, setBlock] = React.useState<SuggestedAccount | null>(null)
  const [report, setReport] = React.useState<SuggestedAccount | null>(null)
  const [story, setStory] = React.useState<SuggestedAccount | null>(null)
  const [busy, setBusy] = React.useState(false)

  const openProfile = React.useCallback((s: SuggestedAccount) => router.push(`/u/${s.id}` as any), [router])
  const playStory = React.useCallback((s: SuggestedAccount) => router.push(`/story/${s.id}` as any), [router])
  const openStory = React.useCallback((s: SuggestedAccount) => {
    let seen = false
    try { seen = storage.getItem(STORY_HINT_KEY) === '1' } catch { /* no store: show the hint */ }
    if (seen) playStory(s)
    else setStory(s)
  }, [playStory])
  const openMore = React.useCallback((s: SuggestedAccount) => setMenu(s), [])

  const handle = (s: SuggestedAccount | null) => (s ? `@${s.username}` : '')

  const sheets = (
    <>
      <ActionSheet
        visible={!!menu}
        onClose={() => setMenu(null)}
        title={menu?.displayName}
        subtitle={handle(menu)}
        actions={[
          { label: TEXT.why, icon: 'info', onPress: () => { const s = menu; setMenu(null); setWhy(s) } },
          { label: TEXT.never, icon: 'eyeOff', onPress: () => { const s = menu; setMenu(null); if (s) list.dismiss(s, true) } },
          { label: TEXT.report, icon: 'flag', destructive: true, onPress: () => { const s = menu; setMenu(null); setReport(s) } },
          { label: TEXT.block, icon: 'block', destructive: true, onPress: () => { const s = menu; setMenu(null); setBlock(s) } },
        ]}
      />
      <ActionSheet
        visible={!!why}
        onClose={() => setWhy(null)}
        title={TEXT.why}
        subtitle={why ? whyText(why.reason) : undefined}
        actions={[]}
        cancelLabel={TEXT.gotIt}
      />
      <ConfirmSheet
        visible={!!block}
        onClose={() => setBlock(null)}
        title={TEXT.blockTitle(handle(block))}
        message={TEXT.blockBody}
        confirmLabel={TEXT.block}
        icon="block"
        destructive
        loading={busy}
        onConfirm={() => {
          const s = block
          setBlock(null)
          if (!s || busy) return
          setBusy(true)
          api.users.block(s.id)
            .then(() => { list.remove(s.id); toast.ok(TEXT.blocked(handle(s))) })
            .catch(e => toast.error(errorText(e)))
            .finally(() => setBusy(false))
        }}
      />
      <ReportSheet
        visible={!!report}
        onClose={() => setReport(null)}
        targetType="USER"
        targetId={report?.id ?? ''}
        subject={handle(report)}
      />
      <ConfirmSheet
        visible={!!story}
        onClose={() => setStory(null)}
        title={TEXT.storyTitle}
        message={TEXT.storyBody}
        confirmLabel={TEXT.watch}
        icon="eye"
        onConfirm={() => {
          const s = story
          setStory(null)
          try { storage.setItem(STORY_HINT_KEY, '1') } catch { /* asked again next time */ }
          if (s) playStory(s)
        }}
      />
    </>
  )

  return { openProfile, openStory, openMore, sheets }
}
