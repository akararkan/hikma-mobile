/* =========================================================
   One top-level answer and everything hanging off it.

   Clean on purpose: author row (+ overflow for share / report /
   edit), the answer text, its media/sources/links, one like, a
   comment toggle — and the comments (replies) below as a simple
   indented thread, collapsed behind "View N replies". There is no
   accepted state: the author does not pick a winner, so every
   answer is drawn the same.
   ========================================================= */
import React from 'react'
import { useTranslation } from 'react-i18next'
import { StyleSheet, View } from 'react-native'
import Animated, { FadeIn } from 'react-native-reanimated'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Avatar, ExpandableCaption, Icon, IconButton, Spinner, Text, Touchable, VerifiedMark, formatCount } from '@/shared/ui'
import { LimitedText } from '@/features/textmod'
import { LikeButton } from '@/features/qna/components/buttons'
import { AttachmentsBlock, InlineMedia, LinkChips, SourcesBlock } from '@/features/qna/components/AnswerMedia'
import { ReanswerRow } from '@/features/qna/components/ReanswerRow'
import { VoiceNotePlayer } from '@/features/qna/components/VoiceNotePlayer'
import type { AnswerView, AttachmentView, SourceView } from '@/features/qna/components/types'

const CLAMP_LINES = 12

export interface AnswerCardProps {
  answer: AnswerView
  canReply: boolean
  expandedReplies: boolean
  replies: AnswerView[]
  repliesLoading?: boolean
  repliesDone?: boolean
  likeCooldown?: number
  highlighted?: boolean
  highlightedReplyId?: string | null
  onLike: (next: boolean) => void
  onReply: () => void
  onOverflow: () => void
  onExpandReplies: () => void
  onLoadMoreReplies: () => void
  onAuthorPress: (userId: string) => void
  onOpenLink: (url: string) => void
  onMediaPress: () => void
  onSourcePress: (s: SourceView) => void
  onAttachmentPress: (a: AttachmentView) => void
  onReplyTo: (reply: AnswerView) => void
  onReplyOverflow: (reply: AnswerView) => void
}

function AnswerCardBase(p: AnswerCardProps) {
  const { t: tr } = useTranslation()
  const t = useTheme()
  const c = t.colors
  const { answer } = p
  const a = answer._author

  const handles = React.useMemo(() => {
    const m = new Map<string, string>()
    m.set(answer._author.id, answer._author.handle)
    for (const r of p.replies) m.set(r._author.id, r._author.handle)
    return m
  }, [answer._author, p.replies])

  return (
    <Animated.View
      entering={t.prefs.reducedMotion ? undefined : FadeIn.duration(t.ms(200))}
      style={[
        styles.card,
        {
          marginHorizontal: t.layout.screenPadding,
          borderRadius: t.radius.md,
          backgroundColor: c.surface,
          borderColor: p.highlighted ? c.accent : c.border,
          borderWidth: p.highlighted ? 1 : StyleSheet.hairlineWidth,
        },
      ]}
    >
      <View style={styles.authorRow}>
        <Avatar quiet uri={a.profileImage} name={a.full} seed={a.id} size={32} onPress={() => p.onAuthorPress(a.id)} />
        <View style={styles.flex}>
          <View style={styles.nameRow}>
            <Touchable onPress={() => p.onAuthorPress(a.id)} feedback="none" noAutoHitSlop>
              <Text variant="subhead" weight="600" numberOfLines={1} align="ui">{a.full}</Text>
            </Touchable>
            {a.verified ? <VerifiedMark size={12} /> : null}
          </View>
          <Text variant="caption" tone="muted" numberOfLines={1} align="ui" style={{ marginTop: space.xxs }}>
            @{a.handle} · {answer.time}{answer.edited ? ` · ${tr('qna.edited')}` : ''}
          </Text>
        </View>
        <IconButton name="more" quiet onPress={p.onOverflow} size={18} color={c.textFaint} accessibilityLabel={tr('qna.answerOptions')} />
      </View>

      {/* Long answers clamp with the platform ellipsis; when cut, the TEXT is the control (tap to expand, tap again
          to collapse) — no "Show more" label. */}
      <LimitedText limited={(answer as any).limited} authorId={a.id} note={(answer as any).limitedNote} style={{ marginTop: space.sm }}>
        <ExpandableCaption text={answer.body} lines={CLAMP_LINES} variant="body" style={{ marginTop: space.sm }} />
      </LimitedText>

      <InlineMedia answer={answer} onPress={p.onMediaPress} />

      {answer.voiceUrl ? (
        <View style={{ marginTop: space.md }}>
          <VoiceNotePlayer url={answer.voiceUrl} durationSeconds={answer.voiceDurationSeconds} />
        </View>
      ) : null}

      <LinkChips links={answer.links} onPress={p.onOpenLink} />
      <SourcesBlock sources={answer.sources} onPress={p.onSourcePress} />
      <AttachmentsBlock attachments={answer.attachments} onPress={p.onAttachmentPress} />

      <View style={[styles.footer, { borderTopColor: c.separator }]}>
        <LikeButton liked={answer._liked} count={answer.likes} cooldown={p.likeCooldown} onToggle={p.onLike} />
        {p.canReply ? (
          <Touchable onPress={p.onReply} feedback="none" style={styles.action} accessibilityLabel={tr('qna.commentOnAnswer')}>
            <Icon name="comment" size={17} color={c.textMuted} />
            {answer.replyCount > 0 ? (
              <Text variant="footnote" weight="600" tone="secondary">{formatCount(answer.replyCount)}</Text>
            ) : null}
          </Touchable>
        ) : null}
      </View>

      {answer.replyCount > 0 || p.replies.length ? (
        <View style={{ marginTop: space.xs }}>
          {!p.expandedReplies ? (
            <Touchable onPress={p.onExpandReplies} feedback="none" noAutoHitSlop style={styles.expander}>
              <Icon name="down" size={15} color={c.accentInk} />
              <Text variant="footnote" weight="600" tone="accent" align="ui">
                {answer.replyCount === 1 ? tr('qna.viewReply') : tr('qna.viewReplies', { count: answer.replyCount })}
              </Text>
            </Touchable>
          ) : (
            <View style={[styles.thread, { borderStartColor: c.border }]}>
              {p.replies.map(r => (
                <ReanswerRow
                  key={r.id}
                  reply={r}
                  rootAuthorId={answer.author}
                  replyToHandle={r.replyToUserId ? handles.get(r.replyToUserId) ?? null : null}
                  canReply={p.canReply}
                  highlighted={p.highlightedReplyId === r.id}
                  onReply={() => p.onReplyTo(r)}
                  onOverflow={() => p.onReplyOverflow(r)}
                  onAuthorPress={() => p.onAuthorPress(r._author.id)}
                  onOpenLink={p.onOpenLink}
                />
              ))}
              {p.repliesLoading ? <Spinner /> : null}
              {!p.repliesLoading && !p.repliesDone ? (
                <Touchable onPress={p.onLoadMoreReplies} feedback="none" noAutoHitSlop style={{ paddingVertical: space.sm }}>
                  <Text variant="footnote" tone="accent" align="ui">{tr('qna.loadMoreReplies')}</Text>
                </Touchable>
              ) : null}
              {!p.repliesLoading && p.repliesDone && !p.replies.length ? (
                <Text variant="footnote" tone="faint" align="ui" style={{ paddingVertical: space.sm }}>{tr('qna.noRepliesYet')}</Text>
              ) : null}
            </View>
          )}
        </View>
      ) : null}
    </Animated.View>
  )
}

export const AnswerCard = React.memo(AnswerCardBase)

const styles = StyleSheet.create({
  card: { padding: space.md2, marginTop: space.md, overflow: 'hidden' },
  authorRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm2 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs2, flexWrap: 'wrap' },
  flex: { flex: 1 },
  footer: {
    flexDirection: 'row', alignItems: 'center', gap: space.xl,
    marginTop: space.md, paddingTop: space.sm2, borderTopWidth: StyleSheet.hairlineWidth, minHeight: 36,
  },
  action: { flexDirection: 'row', alignItems: 'center', gap: space.xs2 },
  expander: { flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingVertical: space.sm },
  thread: { marginStart: space.sm, paddingStart: space.md, borderStartWidth: 2 },
})
