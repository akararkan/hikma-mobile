/* =========================================================
   useWriteNotices: what a composer shows after a write the server did not just publish.

     noteError(e)  a text BLOCK (400 CONTENT_REJECTED): remembers it so "Ask for a review" can show when appealable.
                   Returns true when `e` was a block. The call site still shows `moderationText(e)` as before
                   (the sentence now comes from the key) and keeps the draft.
     noteHeld(res) a 2xx that says `held: true`: shows "Under review" and the hold sentence. The item is NOT published.
     clear()       when the person types again or sends again.
   `node` renders both. No word, reason or score is ever involved.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { AskForReview } from '../components/AskForReview'
import { HeldNote } from '../components/HeldNote'
import { heldWrite, textRefusal, type TextRefusal } from '../lib/refusal'
import { space } from '@/shared/theme/tokens'

export interface WriteNotices {
  refusal: TextRefusal | null
  held: boolean
  noteError: (e: unknown) => boolean
  noteHeld: (res: unknown) => boolean
  clear: () => void
  node: React.ReactNode
}

export function useWriteNotices(): WriteNotices {
  const [refusal, setRefusal] = React.useState<TextRefusal | null>(null)
  const [held, setHeld] = React.useState(false)
  const noteError = React.useCallback((e: unknown) => {
    const r = textRefusal(e)
    setRefusal(r)
    setHeld(false)
    return r !== null
  }, [])
  const noteHeld = React.useCallback((res: unknown) => {
    const h = heldWrite(res)
    if (!h) return false
    setHeld(true)
    setRefusal(null)
    return true
  }, [])
  const clear = React.useCallback(() => { setRefusal(null); setHeld(false) }, [])
  const node = held || refusal?.appealable ? (
    <View style={styles.wrap}>
      {held ? <HeldNote /> : null}
      {refusal?.appealable && refusal.decisionId ? <AskForReview decisionId={refusal.decisionId} /> : null}
    </View>
  ) : null
  return { refusal, held, noteError, noteHeld, clear, node }
}

const styles = StyleSheet.create({ wrap: { paddingHorizontal: space.md, paddingTop: space.xs } })
