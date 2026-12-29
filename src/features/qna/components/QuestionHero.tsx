/* =========================================================
   The detail page's header block. Stateless on purpose — the
   screen owns the question object so an SSE counter and an
   optimistic toggle cannot land in two different copies.
   ========================================================= */
import React from 'react'
import { useTranslation } from 'react-i18next'
import { StyleSheet, View } from 'react-native'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { RichText } from '@/shared/lib/richtext'
import { Avatar, Chip, NumericText, Text, Touchable, VerifiedMark, formatCount } from '@/shared/ui'
import { BarAction } from '@/features/qna/components/buttons'
import { QuestionCover } from '@/features/qna/components/QuestionCover'
import { StatusPills } from '@/features/qna/components/StatusPills'
import type { QuestionView } from '@/features/qna/components/types'
import { coverDrawable, heroRatio } from '@/features/qna/lib/qnaView'

export interface QuestionHeroProps {
  question: QuestionView
  isAuthor: boolean
  shares: number
  saveCooldown?: number
  canAnswer: boolean
  onSave: () => void
  onLongPressSave: () => void
  onShare: () => void
  onAnswer: () => void
  onMore: () => void
  onEdit: () => void
  onManage: () => void
  onAuthorPress: () => void
  onTagPress: (tag: string) => void
  onMentionPress: (handle: string) => void
}

export function QuestionHero(p: QuestionHeroProps) {
  const { t: tr } = useTranslation()
  const t = useTheme()
  const c = t.colors
  const q = p.question
  const a = q._author

  return (
    <View style={{ borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.separator }}>
      {/* The cover is a full-bleed hero: its own shape within 1:1..2:1, reserved up front. */}
      {coverDrawable(q.cover) ? <QuestionCover cover={q.cover!} use="large" ratio={heroRatio(q.cover)} isOwner={p.isAuthor} /> : null}
      <View style={{ padding: t.layout.screenPadding }}>
        <View style={styles.authorRow}>
          <Avatar quiet uri={a.profileImage} name={a.full} seed={a.id} size={40} onPress={p.onAuthorPress} />
          <Touchable onPress={p.onAuthorPress} feedback="none" noAutoHitSlop style={styles.flex}>
            <View style={styles.nameRow}>
              <Text variant="headline" numberOfLines={1} align="ui" style={styles.shrink}>{a.full}</Text>
              {a.verified ? <VerifiedMark size={15} /> : null}
            </View>
            <Text variant="footnote" tone="muted" numberOfLines={1} align="ui" style={{ marginTop: space.xxs }}>
              @{a.handle} · {q.time}{q.formattedDate ? ` · ${q.formattedDate}` : ''}
            </Text>
          </Touchable>
        </View>

        <Text variant="title2" align="auto" style={{ marginTop: space.md }}>{q.title}</Text>

        {q.body ? (
          <View style={{ marginTop: space.sm2 }}>
            <RichText
              body={q.body}
              onPressMention={p.onMentionPress}
              onPressTag={p.onTagPress}
            />
          </View>
        ) : null}

        {q.tags.length ? (
          <View style={[styles.wrap, { marginTop: space.md }]}>
            {q.tags.map(tag => <Chip quiet key={tag} label={`#${tag}`} tone="accent" onPress={() => p.onTagPress(tag)} />)}
          </View>
        ) : null}

        <View style={{ marginTop: space.md }}>
          <StatusPills question={q} size="md" />
        </View>

        <View style={[styles.wrap, { marginTop: space.md, gap: space.lg }]}>
          <Metric value={q.views} label={tr('qna.statViews')} />
          <Metric value={q.answers} label={q.answers === 1 ? tr('qna.statAnswer') : tr('qna.statAnswers')} />
          <Metric value={q.saves} label={q.saves === 1 ? tr('qna.statSave') : tr('qna.statSaves')} />
          <Metric value={p.shares} label={p.shares === 1 ? tr('qna.statShare') : tr('qna.statShares')} />
        </View>
      </View>

      <View style={[styles.bar, { borderTopColor: c.separator }]}>
        <BarAction icon="edit" label={tr('qna.answer')} onPress={p.onAnswer} disabled={!p.canAnswer} />
        <View style={[styles.barDivider, { backgroundColor: c.separator }]} />
        <BarAction
          icon="bookmark"
          label={q.saved ? tr('qna.saved') : tr('qna.save')}
          active={q.saved}
          onPress={p.onSave}
          onLongPress={p.onLongPressSave}
          disabled={(p.saveCooldown ?? 0) > 0}
        />
        <View style={[styles.barDivider, { backgroundColor: c.separator }]} />
        <BarAction icon="share" label={tr('qna.share')} onPress={p.onShare} />
        <View style={[styles.barDivider, { backgroundColor: c.separator }]} />
        <BarAction icon="more" label={tr('qna.more')} onPress={p.onMore} />
      </View>

      {p.isAuthor ? (
        <View style={[styles.ownerRow, { borderTopColor: c.separator }]}>
          <Chip quiet label={tr('qna.edit')} icon="edit" tone="neutral" onPress={p.onEdit} />
          <Chip quiet label={coverDrawable(q.cover) || q.cover ? tr('qna.changeCover') : tr('qna.addCover')} icon="gallery" tone="neutral" onPress={p.onEdit} />
          <Chip quiet label={tr('qna.answerSettings')} icon="settings" tone="neutral" onPress={p.onManage} />
        </View>
      ) : null}
    </View>
  )
}

function Metric({ value, label }: { value: number; label: string }) {
  return (
    <View style={styles.metric}>
      <NumericText variant="footnote" weight="600" tone="secondary">{formatCount(value)}</NumericText>
      <Text variant="footnote" tone="muted">{label}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  authorRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs2 },
  shrink: { flexShrink: 1 },
  flex: { flex: 1 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.xs2 },
  metric: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  bar: { flexDirection: 'row', alignItems: 'stretch', borderTopWidth: StyleSheet.hairlineWidth, minHeight: 48 },
  barDivider: { width: StyleSheet.hairlineWidth, marginVertical: space.sm2 },
  ownerRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.sm, borderTopWidth: StyleSheet.hairlineWidth },
})
