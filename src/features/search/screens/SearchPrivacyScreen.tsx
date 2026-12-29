/* =========================================================
   Settings → Privacy → Search & history (spec §13).

   · Save my searches        off also DELETES the saved searches
   · Personalize results     language, followed tags and interests
                             may reorder results; the best answer
                             stays visible either way
   · Don't show me in search your posts and profile leave search
                             immediately (the server removes them)
   · The saved searches themselves, each removable, and Clear all

   Every switch writes through, adopts the server's answer as the
   truth, and rolls back with the server's own message on failure.
   Query logs are minimised server-side (rotating pseudonym, 90-day
   retention) — the footer says so in plain words.
   ========================================================= */
import React from 'react'
import { errorText } from '@/shared/api'
import {
  Button, Callout, ConfirmSheet, ErrorState, GroupFooter, GroupLabel, Header, ListRow, RowGroup,
  Screen, ScreenScroll, SkeletonList, toast, useSheetState,
} from '@/shared/ui'
import { useSearchHistory, useSearchSettings } from '../hooks/engine'
import { useSearchText } from '../hooks/useSearchText'
import type { EngineSettings } from '../types/engine'

export default function SearchPrivacyScreen() {
  const { s } = useSearchText()
  const cfg = useSearchSettings()
  const hist = useSearchHistory(cfg.settings?.historyEnabled !== false)
  const confirmClear = useSheetState()
  const [optimistic, setOptimistic] = React.useState<Partial<EngineSettings>>({})

  const d: EngineSettings | undefined = cfg.settings ? { ...cfg.settings, ...optimistic } : undefined

  const write = async (patch: Partial<EngineSettings>) => {
    setOptimistic(o => ({ ...o, ...patch }))
    try { await cfg.save.run(patch) }
    catch (e) { toast.error(errorText(e)) }
    finally { setOptimistic(o => { const n = { ...o }; for (const k of Object.keys(patch)) delete n[k as keyof EngineSettings]; return n }) }
  }

  const remove = async (q: string) => { try { await hist.clear.run(q) } catch (e) { toast.error(errorText(e)) } }
  const clearAll = async () => {
    confirmClear.close()
    try { await hist.clear.run(undefined); toast.ok('Search history cleared') } catch (e) { toast.error(errorText(e)) }
  }

  return (
    <Screen background="sunken">
      <Header title={s('search.settings.title')} back />
      {cfg.loading && !d ? <SkeletonList count={5} /> : null}
      {cfg.error && !d ? <ErrorState error={cfg.error} onRetry={cfg.reload} /> : null}
      {d ? (
        <ScreenScroll>
          <Callout tone="info">
            {'Your searches are stored under a rotating pseudonym, not your account, and raw search logs are deleted after 90 days. You decide below what is kept about you.'}
          </Callout>

          <GroupLabel>Your searches</GroupLabel>
          <RowGroup>
            <ListRow
              title={s('search.settings.history')}
              subtitle={s('search.settings.history_hint')}
              icon="history"
              accessory={{ kind: 'switch', value: d.historyEnabled, onValueChange: v => { void write({ historyEnabled: v }) } }}
            />
            <ListRow
              title={s('search.settings.personalize')}
              subtitle={s('search.settings.personalize_hint')}
              icon="sparkle"
              accessory={{ kind: 'switch', value: d.personalizationEnabled, onValueChange: v => { void write({ personalizationEnabled: v }) } }}
            />
          </RowGroup>

          <GroupLabel>Visibility</GroupLabel>
          <RowGroup>
            <ListRow
              title={s('search.settings.hide_me')}
              subtitle={s('search.settings.hide_me_hint')}
              icon="eyeOff"
              accessory={{ kind: 'switch', value: d.hiddenFromSearch, onValueChange: v => { void write({ hiddenFromSearch: v }) } }}
            />
          </RowGroup>
          <GroupFooter>{'People who follow you can still find your posts in their feed and on your profile.'}</GroupFooter>

          <GroupLabel>{s('search.recent')}</GroupLabel>
          {d.historyEnabled && hist.rows.length ? (
            <>
              <RowGroup>
                {hist.rows.map(h => (
                  <ListRow
                    key={h.query}
                    title={h.query}
                    icon="search"
                    accessory={{ kind: 'custom', node: <Button label={s('search.history.remove')} variant="secondary" size="sm" onPress={() => { void remove(h.query) }} /> }}
                  />
                ))}
              </RowGroup>
              <RowGroup>
                <ListRow title={s('search.clear_history')} destructive icon="trash" onPress={() => confirmClear.open()} />
              </RowGroup>
            </>
          ) : (
            <GroupFooter>{d.historyEnabled ? s('search.history.empty') : 'Saving is off, so nothing is kept.'}</GroupFooter>
          )}
        </ScreenScroll>
      ) : null}

      <ConfirmSheet
        visible={confirmClear.visible}
        onClose={confirmClear.close}
        title="Clear saved searches?"
        message="This removes every search saved on your account."
        confirmLabel="Clear"
        destructive
        onConfirm={() => void clearAll()}
      />
    </Screen>
  )
}
