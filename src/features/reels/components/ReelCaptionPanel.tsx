/* =========================================================
   The full caption, in a panel over the video.

   Tapping the cut caption opens this. It reads like a short article:

     ─────                       (grabber: drag down to close)
     (avatar)  Name              ✕
               @handle
     ─────────────────────────────
     The whole caption, one paragraph per line. Each paragraph
     takes its OWN direction (first strong letter), so a Sorani
     paragraph is right-to-left even in an English interface and an
     English one stays left-to-right in a Sorani interface; a line of
     only #tags follows the caption. #tags, @mentions and links are
     tappable and drawn in bidi isolates.

     文A Translate                (or "Translated · Show original")
     Thursday, December 24, 2026 at 12:29 PM

   The sheet is as tall as the caption, up to 72% of the screen, and
   scrolls past that (no half-empty "full" stop). It closes with ✕, a
   swipe down, a tap on the video above it, or Back.

   It is the shared AppSheet with `surface="glass"`: a near-opaque
   Oxford-night plate with an Oxford-blue tint and a sky hairline, over
   a dim scrim, so the text is always readable and the video keeps
   playing behind it. Nothing yellow.
   ========================================================= */
import React from 'react'
import { Linking, StyleSheet, View } from 'react-native'
import { Avatar, Icon, Text, Touchable, toast } from '@/shared/ui'
import { AppSheet, useAppSheetControls } from '@/shared/ui/AppSheet'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { STAGE } from '@/features/reels/components/skin'
import { toggleCaptionTranslation, type CaptionTranslation } from '@/features/reels/components/captionTranslations'
import { translateCaption } from '@/features/reels/components/reelActions'
import { captionDir, drawnRun, paragraphDir, paragraphsOf, safeLinkUrl, splitCaption } from '@/features/reels/lib/captionText'
import { fillText, reelText } from '@/features/reels/lib/viewerStrings'
import { cleanHandle, displayNameOf, fullPublishDate, handleRun, nameRun, viewerLang } from '@/features/reels/lib/viewerText'

export interface ReelCaptionPanelProps {
  visible: boolean
  onClose: () => void
  postId: string
  /** The caption to show: the translation while it is showing, else the original. */
  body: string
  translation: CaptionTranslation | null
  /** Offer Translate (the viewer is signed in and there is text). */
  canTranslate: boolean
  handle: string
  avatarUrl: string | null
  authorId: string
  fullName?: string
  publishedAt: string | number | null
  onTag: (tag: string) => void
  onMention: (handle: string) => void
  onAuthor: () => void
}

/* Tags, mentions and links: a soft sky that reads on the night plate (never yellow). */
const LINK_TINT = '#8FCBFF'

export function ReelCaptionPanel(props: ReelCaptionPanelProps) {
  const t = useTheme()
  const S = reelText(viewerLang(t.language))
  return (
    <AppSheet
      visible={props.visible}
      onClose={props.onClose}
      title={`${S.captionTitle} · ${handleRun(props.handle)}`}
      surface="glass"
      bare
      detents={['fit']}
      maxHeightRatio={0.72}
      pauseHost={false}
      header={<PanelHeader {...props} />}
    >
      <PanelBody {...props} />
    </AppSheet>
  )
}

/* The header lives inside the sheet's drag zone: dragging it down closes the panel. */
function PanelHeader({ handle, avatarUrl, authorId, fullName, onAuthor }: ReelCaptionPanelProps) {
  const t = useTheme()
  const S = reelText(viewerLang(t.language))
  const controls = useAppSheetControls()
  const go = (fn: () => void) => { controls.close(); setTimeout(fn, 140) }

  /* A real name on top with the @handle under it; just the @handle when there is no name (or the name IS the handle). */
  const name = displayNameOf(fullName)
  const showName = !!name && name.replace(/^@+/, '').toLowerCase() !== cleanHandle(handle).toLowerCase()

  return (
    <View>
      {/* Decoration only: the drag zone is the whole header, and ✕ / Back / the screen-reader escape close it. */}
      <View style={styles.grabberWrap} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View style={styles.grabber} />
      </View>

      <View style={styles.row}>
        <Touchable
          onPress={() => go(onAuthor)}
          feedback="dim"
          noAutoHitSlop
          accessibilityRole="button"
          accessibilityLabel={fillText(S.openProfile, { handle: handleRun(handle) })}
          style={styles.identity}
        >
          <Avatar uri={avatarUrl} name={name || handle} seed={authorId} size={40} />
          <View style={styles.identityText}>
            {showName ? (
              <>
                <Text variant="headline" weight="700" color={STAGE.fg} align="ui" numberOfLines={1}>{nameRun(name)}</Text>
                {/* One isolated LTR run, so the @ never jumps in an RTL layout. */}
                <Text variant="footnote" color={STAGE.fgMuted} align="ui" numberOfLines={1}>{handleRun(handle)}</Text>
              </>
            ) : (
              <Text variant="headline" weight="700" color={STAGE.fg} align="ui" numberOfLines={1}>{handleRun(handle)}</Text>
            )}
          </View>
        </Touchable>

        <Touchable
          onPress={controls.close}
          feedback="scale"
          noAutoHitSlop
          accessibilityRole="button"
          accessibilityLabel={S.closePanel}
          style={styles.closeBtn}
        >
          <View style={styles.closeDisc}>
            <Icon name="close" size={18} color={STAGE.fg} />
          </View>
        </Touchable>
      </View>
      <View style={styles.rule} />
    </View>
  )
}

function PanelBody({ body, onTag, onMention, postId, translation, canTranslate, publishedAt }: ReelCaptionPanelProps) {
  const t = useTheme()
  const lang = viewerLang(t.language)
  const S = reelText(lang)
  const controls = useAppSheetControls()
  const [translating, setTranslating] = React.useState(false)
  const translate = async () => {
    setTranslating(true)
    try { await translateCaption(postId, lang, S) } finally { setTranslating(false) }
  }
  const paragraphs = React.useMemo(() => paragraphsOf(body), [body])
  /* A line of only #tags / @mentions / links follows the caption's own direction. */
  const bodyDir = React.useMemo(() => captionDir(body, t.dir), [body, t.dir])
  const date = publishedAt != null ? fullPublishDate(publishedAt, lang) : ''
  const go = (fn: () => void) => { controls.close(); setTimeout(fn, 140) }

  const openLink = (raw: string) => {
    const url = safeLinkUrl(raw)
    if (!url) return
    Linking.openURL(url).catch(() => toast.error(url))
  }

  /* Translate sits right under the text it translates, as a quiet link — not a chip above the caption. */
  const translateAction = translation ? (
    <Touchable
      onPress={() => toggleCaptionTranslation(postId)}
      feedback="dim"
      noAutoHitSlop
      accessibilityRole="button"
      accessibilityLabel={translation.showing ? S.showOriginal : S.translate}
      style={styles.action}
    >
      <Icon name="language" size={15} color={LINK_TINT} />
      <Text variant="subhead" weight="600" color={LINK_TINT} numberOfLines={1}>
        {translation.showing ? `${S.translated} · ${S.showOriginal}` : S.translateShort}
      </Text>
    </Touchable>
  ) : canTranslate && body ? (
    <Touchable
      onPress={() => { void translate() }}
      disabled={translating}
      feedback="dim"
      noAutoHitSlop
      accessibilityRole="button"
      accessibilityLabel={S.translate}
      accessibilityState={{ busy: translating }}
      style={styles.action}
    >
      <Icon name="language" size={15} color={LINK_TINT} />
      <Text variant="subhead" weight="600" color={LINK_TINT} numberOfLines={1}>
        {translating ? S.translatingNow : S.translateShort}
      </Text>
    </Touchable>
  ) : null

  return (
    <View style={styles.body}>
      {paragraphs.map((p, i) => {
        if (p === '') return <View key={i} style={styles.spacer} />
        /* A paragraph made of tappable pieces is not plain text, so Text cannot find its direction itself:
           it is worked out here from the first strong letter of the paragraph's words and set explicitly. */
        const dir = paragraphDir(p, bodyDir)
        return (
          <Text
            key={i}
            variant="body"
            color={STAGE.fg}
            align={dir === 'rtl' ? 'right' : 'left'}
            style={[styles.paragraph, { writingDirection: dir }]}
            selectable
          >
            {splitCaption(p).map((seg, j) => {
              const run = drawnRun(seg)
              if (seg.kind === 'tag') {
                return <Text key={j} variant="body" weight="600" color={LINK_TINT} onPress={() => go(() => onTag(seg.value))}>{run}</Text>
              }
              if (seg.kind === 'mention') {
                return <Text key={j} variant="body" weight="600" color={LINK_TINT} onPress={() => go(() => onMention(seg.value))}>{run}</Text>
              }
              if (seg.kind === 'link') {
                return <Text key={j} variant="body" weight="500" color={LINK_TINT} underline onPress={() => openLink(seg.value)}>{run}</Text>
              }
              return <Text key={j} variant="body" color={STAGE.fg}>{run}</Text>
            })}
          </Text>
        )
      })}

      {translateAction || date ? (
        <View style={styles.meta}>
          {translateAction}
          {date ? <Text variant="footnote" color={STAGE.fgFaint} align="ui">{date}</Text> : null}
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  grabberWrap: { alignItems: 'center', paddingTop: space.sm2, paddingBottom: space.xs2 },
  grabber: { width: 40, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.30)' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingStart: space.xl, paddingEnd: space.md, paddingTop: space.xs, paddingBottom: space.md },
  identity: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 44 },
  identityText: { flexShrink: 1, minWidth: 0, gap: 1 },
  closeBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  closeDisc: {
    width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: STAGE.hairline, marginHorizontal: space.xl },
  body: { paddingHorizontal: space.xl, paddingTop: space.lg, paddingBottom: space.sm },
  paragraph: { lineHeight: 25 },
  spacer: { height: space.md },
  meta: { marginTop: space.lg, gap: space.sm },
  action: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: space.xs2, minHeight: 32 },
})
