/* =========================================================
   LimitedText: text the server limited ("hidden behind a warning", docs/moderation/BRIEF.md 4.3).

     reader : one line "This may be hurtful." with Show. The real text is NOT rendered at all until Show (nothing in
              the accessibility tree, nothing to copy). After Show it is plain until the row leaves the screen.
     author : their own text normally, with the small note "Hidden behind a warning for others" and "Ask for a review".
   Wrap the node that draws the text: <LimitedText limited={c.limited} mine={isMine} note={c.limitedNote}>{text}</LimitedText>.
   Without `limited` it renders `children` untouched, so it is safe to put around every comment, caption and bio.
   Round chips, 48 dp targets, start/end only, no yellow.
   ========================================================= */
import React from 'react'
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { useRouter } from 'expo-router'
import { useAuth } from '@/shared/session/AuthContext'
import { Icon, Text, Touchable } from '@/shared/ui'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { radius, space } from '@/shared/theme/tokens'
import { limitedView } from '../lib/limited'
import { useTextmodText } from '../hooks/useTextmodText'

export interface LimitedTextProps {
  limited?: boolean | null
  /** The viewer wrote it. Or pass `authorId` and the viewer is looked up. */
  mine?: boolean | null
  /** Who wrote the text: `mine` is then "is that the signed-in person". */
  authorId?: string | number | null
  /** `limitedNote` from the server (the author's own item). Informational: `mine` decides what is drawn. */
  note?: boolean | null
  /** "Ask for a review" for the author. Default: open Your recent decisions. */
  onAskReview?: () => void
  /** Draw the cover as one compact line (a one-line bio, a list row). */
  compact?: boolean
  style?: StyleProp<ViewStyle>
  children?: React.ReactNode
}

export function LimitedText({ limited, mine, authorId, note, onAskReview, compact, style, children }: LimitedTextProps) {
  const [shown, setShown] = React.useState(false)
  const { user } = useAuth()
  const isMine = mine ?? (authorId != null && user?.id != null && String(authorId) === String(user.id))
  const view = limitedView({ limited, mine: isMine, limitedNote: note }, shown)
  if (view.mode === 'plain') return <>{children}</>
  if (view.mode === 'cover') return <LimitedCover compact={compact} style={style} onShow={() => setShown(true)} />
  return (
    <View style={style}>
      {children}
      <AuthorNote onAskReview={onAskReview} />
    </View>
  )
}

function LimitedCover({ onShow, compact, style }: { onShow: () => void; compact?: boolean; style?: StyleProp<ViewStyle> }) {
  const { t } = useTextmodText()
  const th = useTheme()
  const c = th.colors
  return (
    <View style={[styles.cover, { backgroundColor: c.surfaceSunken }, compact ? styles.coverCompact : null, style]}>
      <Icon name="eyeOff" size={16} color={c.textMuted} />
      <Text variant="callout" tone="secondary" align="ui" style={styles.flex} numberOfLines={compact ? 1 : undefined}>
        {t('mod.limitedReader')}
      </Text>
      <Touchable
        onPress={onShow}
        feedback="dim"
        accessibilityRole="button"
        accessibilityLabel={t('mod.showHidden')}
        style={styles.show}
      >
        <Text variant="callout" weight="600" align="ui" style={{ color: c.accentText }}>{t('mod.show')}</Text>
      </Touchable>
    </View>
  )
}

function AuthorNote({ onAskReview }: { onAskReview?: () => void }) {
  const { t } = useTextmodText()
  const th = useTheme()
  const router = useRouter()
  const c = th.colors
  const ask = onAskReview ?? (() => router.push('/settings/safety/decisions'))
  return (
    <View style={styles.note}>
      <Icon name="eyeOff" size={13} color={c.textMuted} />
      <Text variant="caption" tone="muted" align="ui" style={styles.flex}>{t('mod.limited')}</Text>
      <Touchable
        onPress={ask}
        feedback="dim"
        accessibilityRole="link"
        accessibilityLabel={t('mod.appeal')}
        style={styles.ask}
      >
        <Text variant="footnote" weight="600" align="ui" style={{ color: c.accentText }}>{t('mod.appeal')}</Text>
      </Touchable>
    </View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  cover: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingStart: space.md, paddingEnd: space.xs, borderRadius: radius.md, minHeight: 48 },
  coverCompact: { minHeight: 40 },
  /* 48 dp tap target. */
  show: { minHeight: 48, minWidth: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.md },
  note: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.xs2, marginTop: space.xs },
  ask: { minHeight: 48, justifyContent: 'center', paddingHorizontal: space.xs },
})
