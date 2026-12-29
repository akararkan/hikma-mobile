/* =========================================================
   The question card — the Q&A feed, saved list, collection.
   Spec: docs/QNA.md §Card design.

   2026-12-26 (owner: "the worst card with border radius, make
   the best nice style"): the card wears the timeline's plate
   (feeds/components/plate.ts) like Home — square, full width,
   no lines, and the slim solid grey seam bar painted under it.
   Top to bottom:
     cover (optional, 16:9, edge to edge, "Question" badge on it)
     → (no cover: the badge on its own) → title (≤3 lines, bold)
     → excerpt (≤2 lines; when cut, TAPPING THE TEXT expands it)
     → hashtags as light links (first 3 + "+N") → status pills (rare)
     → asker row (avatar 32, name, @handle · time, "…")
     → 1pt rule → answers · views · save · "Answer".
   The cover frame is reserved from its ratio, so a card's height
   never changes after it has been laid out.

   Only the cover, badge and title (and a short excerpt) open the
   question. Every other control is its own button BESIDE that
   target, never inside it: a button inside a button is invalid on
   the web and hides the inner ones from screen readers.

   NO PRESS-STATE VISUALS (feedback="none", `quiet`). Roles,
   labels and 44pt hit areas are intact.

   TRAP worth stating once: `question.answers` is the top-level
   answer COUNT. `question.answerList` is an empty placeholder
   the adapter always emits, so nothing here may iterate it.
   ========================================================= */
import type { TFunction } from 'i18next'
import React from 'react'
import { useTranslation } from 'react-i18next'
import { StyleSheet, View } from 'react-native'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Avatar, Button, ExpandableCaption, Icon, IconButton, Text, Touchable, VerifiedMark } from '@/shared/ui'
import { LimitedText } from '@/features/textmod'
import { FEED_GUTTER, FEED_RULE, feedPlate, plateColors } from '@/features/feeds/components/plate'
import { MetricStat, SaveButton } from '@/features/qna/components/buttons'
import { QuestionCover } from '@/features/qna/components/QuestionCover'
import { StatusPills } from '@/features/qna/components/StatusPills'
import type { QuestionView } from '@/features/qna/components/types'
import {
  COVER_RATIO, canModifyQuestion, coverDrawable, isolatedHandle, visibleTags,
} from '@/features/qna/lib/qnaView'

/** Card geometry — the skeleton (QnaState) imports these so the two can never drift. */
export const CARD_PAD = FEED_GUTTER         // 14, the timeline gutter
export const CARD_COVER_RADIUS = 0          // edge to edge, square
export const CARD_TITLE_LINES = 3
export const CARD_EXCERPT_LINES = 2

/* Every callback takes the QUESTION back. FlashList's ViewHolder memo compares
   renderItem by identity, so a list that writes `onPress={() => open(item)}`
   mints a fresh renderItem — and re-renders every mounted cell — on each
   parent render, and this component's own React.memo never hits because its
   props are new lambdas. Item-first means ONE handler serves the whole list. */
export interface QuestionCardProps {
  question: QuestionView
  onPress: (q: QuestionView) => void
  onAuthorPress: (q: QuestionView) => void
  onTagPress: (tag: string) => void
  onToggleSave: (q: QuestionView) => void
  onLongPressSave?: (q: QuestionView) => void
  onOverflow: (q: QuestionView) => void
  /** Shows the "Answer" call to action when the question is open for answers. */
  onAnswer?: (q: QuestionView) => void
  /** The "Saved {relative}" line — only the saved-list endpoints send savedAt. */
  showSavedAt?: boolean
  saveCooldown?: number
  saveDisabled?: boolean
  /** The signed-in viewer's id — only the owner sees a cover's moderation note. A scalar, so the list's renderItem stays stable. */
  viewerId?: string | null
}

/** Open for new answers? Mirrors the composer gate without needing the user. */
function opensForAnswers(q: QuestionView): boolean {
  if (q.answersLocked) return false
  if (q.status !== 'OPEN' && q.status !== 'ANSWERED') return false
  return q.acceptsNewAnswers !== false
}

function QuestionCardBase({
  question, onPress, onAuthorPress, onTagPress, onToggleSave, onLongPressSave,
  onOverflow, onAnswer, showSavedAt, saveCooldown = 0, saveDisabled, viewerId,
}: QuestionCardProps) {
  const { t: tr } = useTranslation()
  const t = useTheme()
  const c = t.colors
  const a = question._author
  const { shown: tags, more: overflowTags } = visibleTags(question.tags, 3)
  const cover = coverDrawable(question.cover) ? question.cover : null
  const handle = isolatedHandle(a.handle)

  /* Bound here rather than at the call site: inside a memoized row a closure
     per render costs nothing, and it is what keeps the LIST's handlers — and
     therefore its renderItem — identity-stable. */
  const press = () => onPress(question)
  const author = () => onAuthorPress(question)
  const overflow = () => onOverflow(question)
  const toggleSave = () => onToggleSave(question)
  const longPressSave = onLongPressSave ? () => onLongPressSave(question) : undefined
  const answer = onAnswer && opensForAnswers(question) ? () => onAnswer(question) : undefined

  const badge = (onCover: boolean) => (
    <View style={[styles.badge, { backgroundColor: onCover ? c.surface : c.accentSoft }]}>
      <View style={[styles.qMark, { backgroundColor: c.accent }]}>
        <Text variant="caption" weight="800" color={c.textOnAccent} caps={false}>?</Text>
      </View>
      <Text variant="caption" color={c.accentText}>{tr('qna.question')}</Text>
    </View>
  )

  return (
    <View style={[feedPlate, plateColors(c)]}>
      <Touchable
        onPress={press}
        onLongPress={overflow}
        feedback="none"
        noAutoHitSlop
        accessibilityRole="button"
        accessibilityLabel={tr('qna.cardA11y', { title: question.title, count: question.answers, author: a.full })}
      >
        {cover ? (
          <QuestionCover
            cover={cover}
            use="feed"
            ratio={COVER_RATIO}
            isOwner={canModifyQuestion({ id: viewerId }, question)}
          >
            <View style={styles.badgeOnCover} pointerEvents="none">{badge(true)}</View>
          </QuestionCover>
        ) : null}
        <View style={[styles.head, cover ? null : styles.headBare]}>
          {cover ? null : badge(false)}
          <Text variant="title3" weight="700" numberOfLines={CARD_TITLE_LINES} align="auto">{question.title}</Text>
        </View>
      </Touchable>

      <View style={styles.body}>
        {question.body ? (
          <LimitedText limited={(question as any).limited} authorId={a.id} note={(question as any).limitedNote}>
          {/* Clamped with the platform ellipsis; when it really is cut, the excerpt TEXT is the control (expand /
              collapse in place). A short excerpt opens the question like the title does. */}
          <ExpandableCaption
            text={question.body}
            lines={CARD_EXCERPT_LINES}
            variant="body"
            color={c.textSecondary}
            onPress={press}
          />
          </LimitedText>
        ) : null}

        {tags.length ? (
          <View style={styles.tagRow}>
            {tags.map(tag => (
              <Touchable key={tag} onPress={() => onTagPress(tag)} feedback="none" style={styles.tag} accessibilityRole="link" accessibilityLabel={`#${tag}`}>
                <Text variant="subhead" weight="600" color={c.accentText} numberOfLines={1} align="ui">#{tag}</Text>
              </Touchable>
            ))}
            {overflowTags > 0 ? (
              <Text variant="subhead" tone="muted" align="ui" style={styles.noShrink} accessibilityLabel={tr('qna.moreTags', { count: overflowTags })}>
                {`\u2066+${overflowTags}\u2069`}
              </Text>
            ) : null}
          </View>
        ) : null}

        <StatusPillsRow question={question} />

        <View style={styles.askerRow}>
          <Avatar uri={a.profileImage} name={a.full} seed={a.id} size={32} quiet onPress={author} />
          <Touchable onPress={author} feedback="none" noAutoHitSlop style={styles.askerText} accessibilityRole="link">
            <View style={styles.nameRow}>
              <Text variant="subhead" weight="600" numberOfLines={1} align="ui" style={styles.shrink}>{a.full}</Text>
              {a.verified ? <VerifiedMark size={13} /> : null}
            </View>
            <Text variant="footnote" tone="muted" numberOfLines={1} align="ui">
              {handle ? `${handle} · ` : ''}{question.time}
            </Text>
          </Touchable>
          <IconButton name="more" quiet onPress={overflow} size={20} color={c.textMuted} accessibilityLabel={tr('qna.moreOptions')} />
        </View>

        <View style={[styles.statsRow, { borderTopColor: c.separator }]}>
          <MetricStat icon="comment" value={question.answers} label={tr('qna.statAnswers')} />
          <MetricStat icon="eye" value={question.views} label={tr('qna.statViews')} />
          <View style={styles.spacer} />
          <SaveButton
            saved={question.saved}
            cooldown={saveCooldown}
            disabled={saveDisabled}
            onToggle={toggleSave}
            onLongPress={longPressSave}
          />
          {answer ? <Button label={tr('qna.answer')} icon="edit" variant="primary" size="sm" quiet onPress={answer} /> : null}
        </View>

        {showSavedAt && question.savedAt ? (
          <View style={styles.savedRow}>
            <Icon name="bookmark" size={12} color={c.accentInk} filled />
            <Text variant="footnote" tone="faint" align="ui">{tr('qna.savedAt', { when: relative(question.savedAt, tr) })}</Text>
          </View>
        ) : null}
      </View>
    </View>
  )
}

/** Status pills with their own top margin, so the row costs nothing when there are none. */
function StatusPillsRow({ question }: { question: QuestionView }) {
  const has = question.answersLocked || question.status === 'CLOSED' || question.status === 'ARCHIVED' || question.maxAnswers != null
  if (!has) return null
  return <View style={styles.pills}><StatusPills question={question} /></View>
}

/* Module scope: every `toLocaleDateString` call with an options bag builds a
   fresh Intl.DateTimeFormat internally — ICU pattern resolution on Hermes,
   an order of magnitude dearer than formatting through a cached instance. */
const SAVED_DATE = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

/** The saved-list rows are the only place a client-side relative time is
 *  needed: `savedAt` is a raw instant, unlike `time`, which the server
 *  already renders as prose. */
function relative(iso: string, tr: TFunction): string {
  const then = Date.parse(iso)
  if (!Number.isFinite(then)) return ''
  const s = Math.max(0, Math.round((Date.now() - then) / 1000))
  if (s < 60) return tr('qna.relNow')
  const m = Math.round(s / 60)
  if (m < 60) return tr('qna.relMinutes', { count: m })
  const h = Math.round(m / 60)
  if (h < 24) return tr('qna.relHours', { count: h })
  const d = Math.round(h / 24)
  if (d < 7) return tr('qna.relDays', { count: d })
  const w = Math.round(d / 7)
  if (w < 5) return tr('qna.relWeeks', { count: w })
  return SAVED_DATE.format(then)
}

export const QuestionCard = React.memo(QuestionCardBase)

const styles = StyleSheet.create({
  badgeOnCover: { position: 'absolute', start: FEED_GUTTER, bottom: space.md },
  badge: {
    flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: space.xs2,
    height: 26, paddingStart: 3, paddingEnd: space.sm2, borderRadius: 13,
  },
  qMark: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  head: { paddingHorizontal: CARD_PAD, paddingTop: space.md2, gap: space.sm2 },
  headBare: { paddingTop: space.md },
  body: { paddingHorizontal: CARD_PAD, paddingTop: space.xs2, paddingBottom: space.sm2 },
  tagRow: { flexDirection: 'row', flexWrap: 'nowrap', alignItems: 'center', columnGap: space.md, marginTop: space.sm2, overflow: 'hidden' },
  tag: { flexShrink: 1, minWidth: 0, paddingVertical: space.xxs },
  noShrink: { flexShrink: 0 },
  pills: { marginTop: space.sm },
  askerRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm2, marginTop: space.md },
  askerText: { flex: 1, minWidth: 0 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  shrink: { flexShrink: 1 },
  statsRow: {
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.lg, rowGap: space.sm,
    marginTop: space.md, paddingTop: space.sm2, borderTopWidth: FEED_RULE,
  },
  spacer: { flexGrow: 1, flexShrink: 1, flexBasis: 0 },
  savedRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs2, marginTop: space.sm },
})
