/* =========================================================
   A depth-1 reply (a "comment" on an answer).

   Deliberately plain: no like, no accept, no reply count. A
   comment is a short conversational turn — text, optional
   media/voice/links, and a single Reply action.

   "Replying to @X" only appears when `replyToUserId` differs
   from the thread root's author — the server hoists a reply-to-
   a-reply into a sibling and keeps the real target here, which
   is the only thing that makes a flat list readable.
   ========================================================= */
import React from 'react'
import { useTranslation } from 'react-i18next'
import { StyleSheet, View } from 'react-native'
import Animated, { FadeIn } from 'react-native-reanimated'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Avatar, Icon, IconButton, Text, Touchable } from '@/shared/ui'
import { InlineMedia, LinkChips } from '@/features/qna/components/AnswerMedia'
import { VoiceNotePlayer } from '@/features/qna/components/VoiceNotePlayer'
import type { AnswerView } from '@/features/qna/components/types'
import { mentionSpans } from '@/shared/lib/richtext'
import { opensWithMention } from '@/shared/lib/replyMention'
import { router } from 'expo-router'

export interface ReanswerRowProps {
  reply: AnswerView
  rootAuthorId: string
  /** Resolved by the caller from the loaded rows: the wire carries only an id. */
  replyToHandle?: string | null
  canReply: boolean
  /** Full-bleed on the thread page; inset behind a rail inside a card. */
  variant?: 'inset' | 'page'
  highlighted?: boolean
  onReply: () => void
  onOverflow: () => void
  onAuthorPress: () => void
  onOpenLink: (url: string) => void
  onReplyToPress?: () => void
}

function ReanswerRowBase({
  reply, rootAuthorId, replyToHandle, canReply,
  variant = 'inset', highlighted, onReply, onOverflow, onAuthorPress, onOpenLink, onReplyToPress,
}: ReanswerRowProps) {
  const { t: tr } = useTranslation()
  const t = useTheme()
  const c = t.colors
  const a = reply._author
  const page = variant === 'page'
  /* A reply written with the "@username" flow already names the person in its first word (shared/lib/
     replyMention), so the label above would say it twice; older replies keep the label. */
  const showReplyTo = !!reply.replyToUserId && reply.replyToUserId !== rootAuthorId
    && !opensWithMention(reply.body, replyToHandle)

  return (
    <Animated.View
      entering={t.prefs.reducedMotion ? undefined : FadeIn.duration(t.ms(180))}
      style={[
        page
          ? { paddingHorizontal: t.layout.screenPadding, paddingVertical: space.md2, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.separator }
          : { paddingVertical: space.sm2 },
        highlighted ? { backgroundColor: c.accentSofter } : null,
      ]}
    >
      <View style={styles.row}>
        <Avatar quiet uri={a.profileImage} name={a.full} seed={a.id} size={page ? 32 : 26} onPress={onAuthorPress} />
        <View style={styles.flex}>
          <View style={styles.nameRow}>
            <Touchable onPress={onAuthorPress} feedback="none" noAutoHitSlop>
              <Text variant="footnote" weight="600" numberOfLines={1} align="ui">{a.full}</Text>
            </Touchable>
            <Text variant="caption" tone="faint" numberOfLines={1} align="ui">
              · {reply.time}{reply.edited ? ` · ${tr('qna.edited')}` : ''}
            </Text>
          </View>

          {showReplyTo ? (
            <Touchable onPress={onReplyToPress} disabled={!onReplyToPress} feedback="none" noAutoHitSlop style={{ marginTop: space.xxs }}>
              <Text variant="caption" tone="accent" align="ui">
                {tr('qna.replyingTo', { who: replyToHandle ? `@${replyToHandle}` : tr('qna.anotherReply') })}
              </Text>
            </Touchable>
          ) : null}
        </View>
        <IconButton name="more" quiet onPress={onOverflow} size={15} color={c.textFaint} accessibilityLabel={tr('qna.replyOptions')} />
      </View>

      <View style={{ marginStart: page ? 44 : 36 }}>
        <Text variant={page ? 'body' : 'callout'} align="auto" style={{ marginTop: space.xs }}>
          <MentionRuns text={reply.body} color={c.accent} />
        </Text>

        <InlineMedia answer={reply} />
        {reply.voiceUrl ? (
          <View style={{ marginTop: space.sm2 }}>
            <VoiceNotePlayer url={reply.voiceUrl} durationSeconds={reply.voiceDurationSeconds} compact />
          </View>
        ) : null}
        <LinkChips links={reply.links} onPress={onOpenLink} />

        {canReply ? (
          <Touchable onPress={onReply} feedback="none" style={[styles.action, styles.replyAction]} accessibilityLabel={tr('qna.replyTo', { name: a.full })}>
            <Icon name="reply" size={15} color={c.textMuted} />
            <Text variant="caption" tone="muted">{tr('qna.reply')}</Text>
          </Touchable>
        ) : null}
      </View>
    </Animated.View>
  )
}

export const ReanswerRow = React.memo(ReanswerRowBase)

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm2 },
  flex: { flex: 1 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs2, flexWrap: 'wrap' },
  action: { flexDirection: 'row', alignItems: 'center', gap: space.xs2 },
  /* 44pt target without making the row taller than its text needs. */
  replyAction: { minHeight: 44, alignSelf: 'flex-start' },
})

/** The reply's text with each @mention in the accent colour and tappable (to the profile), like posts and research.
 *  Plain text otherwise: Q&A bodies are not markdown. */
function MentionRuns({ text, color }: { text?: string | null; color: string }) {
  const body = text || ''
  const spans = mentionSpans(body).filter(s => !s.followersSentinel)
  if (!spans.length) return <>{body}</>
  const out: React.ReactNode[] = []
  let at = 0
  spans.forEach((s, i) => {
    if (s.start > at) out.push(body.slice(at, s.start))
    out.push(
      <Text key={i} color={color} weight="600" onPress={() => router.push(`/u/${s.handle}`)} accessibilityRole="link">
        {body.slice(s.start, s.end)}
      </Text>,
    )
    at = s.end
  })
  if (at < body.length) out.push(body.slice(at))
  return <>{out}</>
}
