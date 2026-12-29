/* =========================================================
   MediaReviewNotice — the owner's view of a withheld file:
   what is happening to it, and (when restricted) the way to
   ask for another look.

   Reads GET /media/{id}/status. Anyone who is not the owner (or
   a moderator) gets a 403 — that is not an error here, it is the
   answer "this is not yours": the notice then says nothing more
   than the generic line and stops asking.

   Polls with the same shape as ModerationBadge: absolute delays
   from first sight, ending where more asking cannot change the
   answer; the screen, not this component, decides what a cleared
   file looks like (`onCleared` → refetch the row).
   ========================================================= */
import { api } from '@/shared/api'
import {
  APPEAL_COPY, APPEAL_MAX_CHARS, APPEAL_MIN_CHARS, MEDIA_REVIEW_COPY, WITHHELD_PUBLIC_COPY,
  appealLine, isMoving, recheckDelays, reviewState, type MediaReview,
} from '@/features/media/services/mediaModeration'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Button, Callout, Field, Icon, Sheet, Text, Touchable, toast } from '@/shared/ui'
import React from 'react'
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'

export interface MediaReviewNoticeProps {
  assetId: string
  /** Called once when the file turns public. */
  onCleared?: () => void
  style?: StyleProp<ViewStyle>
  /**
   * The small form for a tile that stands where a picture should be (a chat bubble, a story frame): a lock and one
   * line, with the appeal action for the owner of a restricted file. It never shows nothing — when the file turns out
   * to be public (an ordinary dead link) or the read has not answered yet, it shows the quiet image glyph instead.
   */
  compact?: boolean
  /** Compact only: `overlay` uses overlay ink for tiles on a dark ground (story frames, full-screen viewers). */
  tone?: 'surface' | 'overlay'
}

type Load = { review: MediaReview | null; notMine: boolean }

export function MediaReviewNotice({ assetId, onCleared, style, compact, tone = 'surface' }: MediaReviewNoticeProps) {
  const t = useTheme()
  const [load, setLoad] = React.useState<Load>({ review: null, notMine: false })
  const [sheet, setSheet] = React.useState(false)
  const cb = React.useRef({ onCleared })
  React.useEffect(() => { cb.current = { onCleared } }, [onCleared])

  const read = React.useCallback(async (): Promise<Load | null> => {
    try {
      const review = (await api.media.moderation(assetId)) as MediaReview
      return { review, notMine: false }
    } catch (e: any) {
      const code = e?.status ?? e?.response?.status
      if (code === 403 || code === 404) return { review: null, notMine: true }
      return null   // a failed read is a missed slot, not an answer
    }
  }, [assetId])

  React.useEffect(() => {
    let cancelled = false
    const timers: ReturnType<typeof setTimeout>[] = []
    const apply = (next: Load) => {
      if (cancelled) return false
      setLoad(next)
      if (next.review && reviewState(next.review) === 'live') { cancelled = true; cb.current.onCleared?.(); return false }
      return true
    }
    ;(async () => {
      const first = await read()
      if (!first || !apply(first) || first.notMine) return
      const delays = recheckDelays(reviewState(first.review))
      for (const at of delays) {
        timers.push(setTimeout(async () => {
          if (cancelled) return
          const fresh = await read()
          if (fresh) apply(fresh)
        }, at))
      }
    })()
    return () => { cancelled = true; timers.forEach(clearTimeout) }
  }, [assetId, read])

  if (compact) {
    const ink = tone === 'overlay' ? t.colors.overlayTextMuted : t.colors.textFaint
    const st = load.notMine ? 'notMine' : load.review ? reviewState(load.review) : 'reading'
    const withheld = st === 'notMine' || (st !== 'reading' && st !== 'live')
    const canAskAgain = st === 'restricted' && !!load.review?.appeal?.canAppeal
    const label = st === 'notMine' ? WITHHELD_PUBLIC_COPY.badge : st !== 'reading' && st !== 'live' ? MEDIA_REVIEW_COPY[st].badge : null
    return (
      <View style={[styles.tile, style]} accessible accessibilityLabel={label ?? undefined}>
        <Icon name={withheld ? 'lock' : 'image'} size={20} color={ink} />
        {label ? <Text variant="caption" color={ink} align="center" style={styles.tileLabel}>{label}</Text> : null}
        {canAskAgain ? (
          <Touchable onPress={() => setSheet(true)} feedback="dim" accessibilityRole="button" accessibilityLabel={APPEAL_COPY.action}>
            <Text variant="caption" color={tone === 'overlay' ? t.colors.overlayText : t.colors.accent} align="center" style={styles.tileLabel}>
              {APPEAL_COPY.action}
            </Text>
          </Touchable>
        ) : null}
        {canAskAgain ? (
          <AppealSheet
            assetId={assetId}
            visible={sheet}
            onClose={() => setSheet(false)}
            onSent={fresh => { setSheet(false); if (fresh) setLoad({ review: fresh, notMine: false }) }}
          />
        ) : null}
      </View>
    )
  }

  if (load.notMine) {
    return <Text variant="footnote" tone="muted" align="ui" style={style as any}>{WITHHELD_PUBLIC_COPY.note}</Text>
  }
  const state = reviewState(load.review)
  if (state === 'live') return null
  const copy = MEDIA_REVIEW_COPY[state]
  const review = load.review
  const canAppeal = state === 'restricted' && !!review?.appeal?.canAppeal
  const line = appealLine(review)

  return (
    <View style={style}>
      <Callout
        tone={state === 'restricted' ? 'danger' : state === 'unavailable' ? 'neutral' : 'info'}
        icon={isMoving(state) ? 'clock' : 'lock'}
        title={copy.title}
        actionLabel={canAppeal ? APPEAL_COPY.action : undefined}
        onAction={canAppeal ? () => setSheet(true) : undefined}
      >
        {line ? `${copy.note} ${line}` : copy.note}
      </Callout>
      {canAppeal ? (
        <AppealSheet
          assetId={assetId}
          visible={sheet}
          onClose={() => setSheet(false)}
          onSent={fresh => { setSheet(false); if (fresh) setLoad({ review: fresh, notMine: false }) }}
        />
      ) : null}
    </View>
  )
}

function AppealSheet({ assetId, visible, onClose, onSent }: {
  assetId: string; visible: boolean; onClose: () => void; onSent: (fresh: MediaReview | null) => void
}) {
  const [text, setText] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | undefined>()

  const submit = async () => {
    const clean = text.trim()
    if (clean.length < APPEAL_MIN_CHARS) { setError(APPEAL_COPY.tooShort); return }
    setBusy(true)
    setError(undefined)
    try {
      const fresh = (await api.media.appeal(assetId, clean)) as MediaReview
      toast.ok(APPEAL_COPY.sent)
      setText('')
      onSent(fresh)
    } catch (e: any) {
      setError(e?.message && typeof e.message === 'string' && e.status && e.status < 500 ? e.message : APPEAL_COPY.failed)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet visible={visible} onClose={onClose} title={APPEAL_COPY.sheetTitle} subtitle={APPEAL_COPY.sheetNote}>
      <View style={{ gap: space.md, paddingBottom: space.lg }}>
        <Field
          value={text}
          onChangeText={setText}
          placeholder={APPEAL_COPY.placeholder}
          multiline
          maxLength={APPEAL_MAX_CHARS}
          error={error}
          editable={!busy}
        />
        <Button label={APPEAL_COPY.submit} onPress={submit} loading={busy} disabled={busy} />
      </View>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  tile: { alignItems: 'center', justifyContent: 'center', gap: space.xs, padding: space.sm },
  tileLabel: { marginTop: 2 },
})
