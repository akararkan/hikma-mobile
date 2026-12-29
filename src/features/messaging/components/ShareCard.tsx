/* =========================================================
   The shared-content card inside a chat bubble.

   The backend sends a share as a plain TEXT body carrying a
   short link (lib/shareLinks) — no preview payload, no
   tombstone flag. So the card hydrates itself from the
   entity's own public GET, through a module cache so a
   thread with the same post shared five times fetches once,
   and a recycled FlashList row remounts for free.

   Unavailable content is a fact, not an error: a deleted post,
   a hidden paper and a block edge all answer 404 the same way
   (research.md "a block edge answers 404 exactly like a
   deletion"), so a 404 caches as a quiet "no longer available"
   plate — never a toast, never a retry loop. Anything else
   (network, 500) stays UNcached so the next mount retries.

   TWO FORMS, and the content picks.

   · HERO — a share that owns a picture (a post, a reel) leads
     with it: full-bleed to the bubble's content width, at the
     media's own aspect, with the name and the caption on a
     strip underneath. The maths is MediaGrid's, to the line,
     so a reel someone SENT you is the same size in the thread
     as a reel someone attached. A 44pt thumbnail beside three
     lines of type was the reply-strip grammar, and it made
     every share look like a settings row.
   · COMPACT — a paper, a question, a profile, a live host:
     nothing here has a picture worth a plate, so the icon or
     the face sits at 52pt beside the type.

   Neither form carries a chevron. A card the whole of which is
   the target does not need an arrow to say so, and the arrow
   was most of why this read as a list item.

   Renders inside both bubble sides: everything inks off the
   fg/fgMuted the bubble hands over, the same contract as
   FileTile — no colour literals, no surface of its own beyond
   the sanctioned self-ink wash.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useRouter } from 'expo-router'
import { LinearGradient } from 'expo-linear-gradient'
import { RemoteImage } from '@/shared/ui/RemoteImage'
import { api, isNotFound } from '@/shared/api'
import { assetUrl } from '@/shared/api/config.js'
import type { ShareRef } from '@/shared/lib/shareLinks'
import { withAlpha } from '@/shared/theme/colors'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { radius, setback, shape, space } from '@/shared/theme/tokens'
import { Avatar, Icon, Text, Touchable, type IconName } from '@/shared/ui'
import { formatCount } from '@/shared/ui/Chip'

type Preview = {
  gone?: boolean
  kindLabel: string
  title: string
  sub: string
  thumb: string | null
  /** Faces are circles; content thumbs are plates. */
  round: boolean
  /** The thumb is REAL MEDIA, not a stand-in face or a logo — so it leads the
   *  card at full width instead of sitting beside the type. */
  hero: boolean
  /** w / h of that media, for the hero's height. */
  ratio: number
  /** A play plate over the hero. */
  video: boolean
  /** No picture of its own (a paper or a question without a cover): the card still leads with a cover — the
   *  brand's navy plate carrying the title — so every shared item reads as a thing to open, not a settings row. */
  plate?: boolean
  /** Corner badge on the picture: "1/4" for an album. */
  badge?: string | null
  /** One line of numbers under the title: "3 answers · 120 views". */
  meta?: string | null
  /** The author's face beside the name in the strip. */
  face?: string | null
  faceSeed?: string | null
}

/* The navy plate for a cover-less paper or question — brand Oxford Blue into its accent, fixed in both schemes
   (it is a cover, like a reel's dark stage, not a surface). Never yellow. */
const PLATE = ['#003366', '#002147'] as const
/** A cover-less card's plate shape: wide, so it frames a title rather than posing as a photo. */
const PLATE_RATIO = 16 / 9

const plural = (n: number, one: string, many: string) => `${formatCount(n)} ${n === 1 ? one : many}`
const metaLine = (...parts: (string | null | false | undefined)[]) => parts.filter(Boolean).join(' · ') || null

/** The post adapters carry the aspect as a string (`'9/16'`, `'16/10'`) rather
 *  than as pixel dimensions — see api/adapters.mediaFromUrls. */
function ratioOf(spec: any, fallback: number): number {
  const m = String(spec || '').match(/^\s*(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)\s*$/)
  const r = m && Number(m[2]) ? Number(m[1]) / Number(m[2]) : NaN
  return Number.isFinite(r) && r > 0 ? r : fallback
}

/** MediaGrid's ceiling, and for the same reason: past this a single picture
 *  stops being a message and starts being the screen. */
const HERO_MAX_H = 320

/** The pill's icon for the label the preview settled on (a post can turn out to be a reel, a video or an album). */
const KIND_ICON: Record<string, IconName> = {
  Post: 'image', Album: 'image', Video: 'play', Reel: 'reels', Paper: 'research', Question: 'qna',
}

const KIND_META: Record<ShareRef['kind'], { label: string; icon: IconName; noun: string }> = {
  post: { label: 'Post', icon: 'image', noun: 'post' },
  research: { label: 'Paper', icon: 'research', noun: 'paper' },
  question: { label: 'Question', icon: 'qna', noun: 'question' },
  invite: { label: 'Invitation', icon: 'people', noun: 'invitation' },
  profile: { label: 'Profile', icon: 'person', noun: 'profile' },
  story: { label: 'Story', icon: 'camera', noun: 'story' },
}

const oneLine = (s: any) => String(s || '').replace(/\s+/g, ' ').trim()

async function fetchPreview(share: ShareRef): Promise<Preview> {
  const meta = KIND_META[share.kind]
  const base: Preview = {
    kindLabel: meta.label, title: '', sub: '', thumb: null, round: false,
    hero: false, ratio: 16 / 10, video: false,
  }

  switch (share.kind) {
    case 'post': {
      const p: any = await api.posts.get(share.ref)
      const reel = p?.type === 'REEL'
      const m = p?.media?.[0]
      const shot = m?.poster || m?.url || null
      const count = Array.isArray(p?.media) ? p.media.length : 0
      return {
        ...base,
        kindLabel: reel ? 'Reel' : count > 1 ? 'Album' : m?.type === 'VIDEO' ? 'Video' : 'Post',
        title: p?._author?.full || (p?._author?.handle ? `@${p._author.handle}` : 'Post'),
        sub: oneLine(p?.body),
        face: shot ? p?._author?.profileImage || null : null,
        faceSeed: p?._author?.id || null,
        badge: !reel && count > 1 ? `1/${count}` : null,
        /* No picture on the post — fall back to the author's face, which is a
           face and therefore a circle beside the type, never a hero. */
        thumb: shot || p?._author?.profileImage || null,
        round: !shot,
        hero: !!shot,
        /* postFromResponse maps every part through mediaFromUrls, which stamps
           16/10 on all of them — true for a photo, wrong for a reel, which is
           9/16 by definition. The post type is the better witness. */
        ratio: reel ? 9 / 16 : ratioOf(m?.ratio, 16 / 10),
        video: m?.type === 'VIDEO',
      }
    }
    case 'research': {
      const dto: any = share.via === 'token'
        ? await api.research.byShareToken(share.ref)
        : await api.research.get(share.ref)
      /* The paper's cover, else its promo video's frame (with a play mark), else the navy plate. */
      const cover = assetUrl(dto?.coverImageUrl || null) || null
      const promo = cover ? null : assetUrl(dto?.videoPromoThumbnailUrl || null) || null
      const shot = cover || promo
      const views = Number(dto?.viewCount) || 0
      const cites = Number(dto?.citationCount) || 0
      return {
        ...base,
        title: oneLine(dto?.title) || 'Research paper',
        sub: dto?.researcherFullName ? `by ${dto.researcherFullName}` : '',
        thumb: shot,
        hero: !!shot,
        plate: !shot,
        ratio: 16 / 9,
        video: !!promo,
        meta: metaLine(views > 0 && plural(views, 'view', 'views'), cites > 0 && plural(cites, 'citation', 'citations')),
      }
    }
    case 'question': {
      const q: any = await api.qna.get(share.ref)
      /* Only an approved cover has a url (questionCoverFrom): one in review or rejected shows the plate. */
      const cover = q?.cover && q.cover.url && q.cover.status !== 'REJECTED' ? q.cover.url : null
      const answers = Number(q?.answers) || 0
      return {
        ...base,
        title: oneLine(q?.title) || 'Question',
        sub: q?._author?.full ? `Asked by ${q._author.full}` : '',
        thumb: cover,
        hero: !!cover,
        plate: !cover,
        ratio: cover && q.cover.aspectRatio ? q.cover.aspectRatio : 16 / 9,
        face: q?._author?.profileImage || null,
        faceSeed: q?._author?.id || null,
        meta: metaLine(answers > 0 ? plural(answers, 'answer', 'answers') : 'Be the first to answer',
          Number(q?.views) > 0 && plural(Number(q.views), 'view', 'views')),
      }
    }
    case 'profile': {
      const u: any = await api.users.getByUsername(share.ref)
      return {
        ...base,
        title: u?.full || `@${share.ref}`,
        sub: u?.handle ? `@${u.handle}` : '',
        thumb: u?.profileImage || null,
        round: true,
      }
    }
    case 'story': {
      const u: any = await api.users.get(share.ref)
      return {
        ...base,
        title: u?.full || 'Story',
        sub: u?.handle ? `@${u.handle}` : '',
        thumb: u?.profileImage || null,
        round: true,
      }
    }
    case 'invite':
      /* An invite token resolves only by JOINING — there is no public
         preview read, so the card states what it is and the /chat/join route
         does the resolving. */
      return { ...base, title: 'You are invited', sub: 'Tap to view the invitation' }
  }
}

/* Settled previews (ok AND 404-gone) live for the session; in-flight promises
   dedupe the burst a thread mount fires. Transient failures cache nothing. */
const settled = new Map<string, Preview>()
const inflight = new Map<string, Promise<Preview>>()

function usePreview(share: ShareRef): Preview | null {
  const key = `${share.kind}:${share.via}:${share.ref}`
  const [prev, setPrev] = React.useState<Preview | null>(() => settled.get(key) ?? null)

  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- restores a cached preview for the new key in the effect that would fetch it
    if (settled.has(key)) { setPrev(settled.get(key)!); return }
    let alive = true
    let p = inflight.get(key)
    if (!p) {
      p = fetchPreview(share)
        .catch(e => {
          if (isNotFound(e)) {
            const gonePrev: Preview = {
              gone: true, kindLabel: KIND_META[share.kind].label, title: '', sub: '',
              thumb: null, round: false, hero: false, ratio: 16 / 10, video: false,
            }
            return gonePrev
          }
          throw e
        })
        .then(res => { settled.set(key, res); return res })
        .finally(() => { inflight.delete(key) })
      inflight.set(key, p)
    }
    p.then(res => { if (alive) setPrev(res) }).catch(() => { /* transient — next mount retries */ })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  return prev
}

export function ShareCard({ share, fg, fgMuted, accent, width, onDark }: {
  share: ShareRef
  fg: string
  fgMuted: string
  /** The caption ink for the kind label — the bubble's quote-who colour. */
  accent: string
  width: number
  /** True inside the own (navy) bubble — deepens the self-ink wash a step. */
  onDark: boolean
}) {
  const t = useTheme()
  const router = useRouter()
  const preview = usePreview(share)
  const meta = KIND_META[share.kind]

  const gone = !!preview?.gone
  const thumb = gone ? null : preview?.thumb ?? null
  const round = !!preview?.round
  const hero = !!preview?.hero && !!thumb
  const plate = !gone && !!preview?.plate
  /* One wash for both forms: the media covers the top of it and what is left
     showing IS the caption strip, which is the whole trick — no second plate,
     no border, nothing that has to be kept in step with the bubble's side. */
  const wash = withAlpha(fg, onDark ? 0.12 : 0.07)

  /* MediaGrid's single-image maths, deliberately unchanged: same clamp, same
     ceiling, so a shared reel and an attached one are the same object. */
  const heroH = hero
    ? Math.min(HERO_MAX_H, Math.round(width / Math.max(0.5, Math.min(2.2, preview!.ratio))))
    : 0

  const shell = (
    <>
      <View style={styles.kindRow}>
        <Text variant="caption" color={accent} align="ui" numberOfLines={1}>
          {preview && !gone ? preview.kindLabel : meta.label}
        </Text>
      </View>
      {gone ? (
        <Text variant="footnote" italic color={fgMuted} align="auto" style={styles.line}>
          This {meta.noun} is no longer available
        </Text>
      ) : (
        <>
          {/* Bigger than the old subhead, and that is the point: on a card the
              picture leads, the name is the second thing read, not the fifth
              thing on the row. */}
          <Text variant="callout" weight="600" color={fg} align="auto" numberOfLines={1} style={styles.line}>
            {preview?.title || '…'}
          </Text>
          {preview?.sub ? (
            <Text variant="footnote" color={fgMuted} align="auto" numberOfLines={2} style={styles.sub}>
              {preview.sub}
            </Text>
          ) : null}
        </>
      )}
    </>
  )

  const seat = {
    onPress: () => router.push(share.route as any),
    feedback: 'dim' as const,
    noAutoHitSlop: true,
    disabled: gone,
    accessibilityRole: 'button' as const,
    accessibilityLabel: gone
      ? `Shared ${meta.noun}, no longer available`
      : `Shared ${meta.noun}${preview?.title ? `: ${preview.title}` : ''}`,
  }

  /* Over the picture: what it is (top-start), how many (top-end). Light ink on the overlay chip, the same pair the
     media viewer uses, so it reads on any photo. */
  const kindPill = preview && !gone ? (
    <View style={[styles.kindPill, { backgroundColor: t.colors.overlayChip }]} pointerEvents="none">
      <Icon name={KIND_ICON[preview.kindLabel] ?? meta.icon} size={12} color={t.colors.overlayText} />
      <Text variant="micro" weight="700" color={t.colors.overlayText} align="ui">{preview.kindLabel}</Text>
    </View>
  ) : null
  const badge = preview?.badge ? (
    <View style={[styles.badge, { backgroundColor: t.colors.overlayChip }]} pointerEvents="none">
      <Text variant="micro" weight="700" color={t.colors.overlayText} align="ui">{preview.badge}</Text>
    </View>
  ) : null

  /* The strip under a cover: for a paper or a question the title leads (2 lines) and the face, the name and the
     numbers follow; for a post the face and the name lead and the caption follows. */
  const titleFirst = share.kind === 'research' || share.kind === 'question'
  const strip = preview && !gone ? (
    <View style={styles.footer}>
      {titleFirst && !plate ? (
        <Text variant="callout" weight="600" color={fg} align="auto" numberOfLines={2}>{preview.title}</Text>
      ) : null}
      <View style={[styles.byline, titleFirst && !plate ? styles.line : null]}>
        {preview.face ? (
          <Avatar uri={preview.face} name={titleFirst ? preview.sub : preview.title} seed={preview.faceSeed || undefined} size={titleFirst ? 18 : 22} quiet />
        ) : null}
        <Text
          variant={titleFirst ? 'footnote' : 'subhead'}
          weight={titleFirst ? '400' : '600'}
          color={titleFirst ? fgMuted : fg}
          align="auto"
          numberOfLines={1}
          style={styles.flex}
        >
          {titleFirst ? preview.sub : preview.title}
        </Text>
      </View>
      {!titleFirst && preview.sub ? (
        <Text variant="footnote" color={fgMuted} align="auto" numberOfLines={2} style={styles.sub}>{preview.sub}</Text>
      ) : null}
      {preview.meta ? (
        <Text variant="footnote" weight="600" color={accent} align="auto" numberOfLines={1} style={styles.sub}>{preview.meta}</Text>
      ) : null}
    </View>
  ) : null

  if (plate) {
    const plateH = Math.round(width / PLATE_RATIO)
    return (
      <Touchable {...seat} feedback="scale" style={[styles.heroCard, { width, backgroundColor: wash }]}>
        <LinearGradient colors={PLATE} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.plate, { width, height: plateH }]}>
          {/* The kind's mark, large and faint, so two plates side by side are told apart at a glance. */}
          <View style={styles.watermark} pointerEvents="none">
            <Icon name={meta.icon} size={Math.round(plateH * 0.62)} color={withAlpha('#B9D6F2', 0.16)} />
          </View>
          <Text variant="headline" serif weight="700" color="#FFFFFF" align="auto" numberOfLines={3} style={styles.plateTitle}>
            {preview!.title}
          </Text>
          {kindPill}
        </LinearGradient>
        {strip}
      </Touchable>
    )
  }

  if (hero) {
    return (
      <Touchable {...seat} feedback="scale" style={[styles.heroCard, { width, backgroundColor: wash }]}>
        {/* Sunken behind the picture, so a slow decode is a quiet plate at the
            card's own size rather than a hole that resizes when it lands. */}
        <View style={{ width, height: heroH, backgroundColor: t.colors.surfaceSunken }}>
          {/* A dead thumbnail (moderation deleted the asset) leaves the quiet
              sunken plate above — the card itself keeps working. */}
          <RemoteImage
            source={thumb!}
            fallback="hidden"
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            transition={140}
            cachePolicy="memory-disk"
            recyclingKey={thumb!}
          />
          {kindPill}
          {badge}
          {preview!.video ? (
            /* MediaGrid's play plate, at MediaGrid's size — a shared reel and
               an attached one must not disagree about what a video looks like. */
            <View style={[StyleSheet.absoluteFill, styles.center]} pointerEvents="none">
              <View style={[styles.play, { backgroundColor: t.colors.overlayChip }]}>
                <Icon name="play" size={20} color={t.colors.overlayText} filled />
              </View>
            </View>
          ) : null}
        </View>
        {strip}
      </Touchable>
    )
  }

  return (
    <Touchable {...seat} style={[styles.card, { width, backgroundColor: wash }]}>
      {thumb ? (
        /* On a dead thumb, fall to the same icon stand-in a thumbless share
           gets — RemoteImage's glyph rides the row's sunken tone. */
        <RemoteImage
          source={thumb}
          fallbackIcon={meta.icon}
          style={[styles.thumb, round ? styles.thumbRound : { borderRadius: t.radius.sm }]}
          contentFit="cover"
          cachePolicy="memory-disk"
          recyclingKey={thumb}
        />
      ) : (
        /* Icon stand-in on its own quiet wash — the FileTile grammar, minus
           the tinted document plate: shares are not documents. */
        <View style={[styles.thumb, round ? styles.thumbRound : { borderRadius: t.radius.sm }, { backgroundColor: withAlpha(fg, 0.1) }]}>
          <Icon name={meta.icon} size={22} color={fgMuted} />
        </View>
      )}
      <View style={styles.flex}>{shell}</View>
    </Touchable>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center' },
  /* A quiet self-ink wash so the card recedes into whichever bubble side it
     sits on. `shape.card`, not `shape.field`, and the same 14 MediaGrid gives
     a picture: this is a piece of content in a bubble, not an input in a form. */
  heroCard: {
    marginBottom: space.xs2, overflow: 'hidden',
    ...setback(shape.card), borderCurve: 'continuous',
  },
  card: {
    flexDirection: 'row', alignItems: 'center', gap: space.md,
    padding: space.sm2, marginBottom: space.xs2, overflow: 'hidden',
    ...setback(shape.card), borderCurve: 'continuous',
  },
  /* The strip under the picture. Roomier than the compact row's padding —
     type that starts at the very edge of a photo reads as a caption that fell
     off it. */
  footer: { paddingHorizontal: space.md, paddingTop: space.sm2, paddingBottom: space.md },
  thumb: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  thumbRound: { borderRadius: 26 },
  plate: { overflow: 'hidden', justifyContent: 'flex-end', padding: space.md },
  plateTitle: { maxWidth: '88%' },
  watermark: { position: 'absolute', end: -space.md, bottom: -space.md },
  kindPill: {
    position: 'absolute', top: space.sm, start: space.sm, flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: space.sm, height: 22, borderRadius: radius.pill,
  },
  badge: {
    position: 'absolute', top: space.sm, end: space.sm, paddingHorizontal: space.sm, height: 22,
    borderRadius: radius.pill, justifyContent: 'center',
  },
  byline: { flexDirection: 'row', alignItems: 'center', gap: space.xs2 },
  kindRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs2 },
  /* 3 and 1: the eyebrow is set in caps with its own tracking, so it already
     carries air under it; the caption needs the opposite. */
  line: { marginTop: space.xs },
  sub: { marginTop: space.xxs },
  play: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
})
