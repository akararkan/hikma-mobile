/* =========================================================
   Captions over an expo-video player, plus the CC toggle.

   Renders nothing until the video has at least one track. The
   default is OFF (a first-time viewer was not asked); the CC
   button turns it on in the reader's language when available
   and cycles to the other languages, then off.

   The player must emit `timeUpdate`: create it with
   `useVideoPlayer(src, p => { p.timeUpdateEventInterval = 0.25 })`.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import type { SubtitleTrack, VideoPlayer } from 'expo-video'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Text, Touchable } from '@/shared/ui'
import { cueAt, listCaptions, loadCues, preferredTrack, type CaptionTrack, type Cue } from '@/features/media/services/captions'

type OverlayProps = { player: VideoPlayer; videoId: string | null | undefined; bottomInset?: number; hls?: boolean }

/** HLS masters carry the caption tracks as SUBTITLES renditions (backend VIDEO_COMPRESSION.md, BF3): the player
 *  renders them natively and the separate WebVTT files are NOT fetched (no double tracks, no extra requests).
 *  Progressive MP4 keeps the WebVTT overlay below. */
export function CaptionOverlay(props: OverlayProps) {
  return props.hls ? <HlsSubtitleToggle player={props.player} /> : <VttCaptions {...props} />
}

/** CC toggle over expo-video's own subtitle tracks (iOS / Android). Hidden when the stream has none. */
function HlsSubtitleToggle({ player }: { player: VideoPlayer }) {
  const t = useTheme()
  const [tracks, setTracks] = React.useState<SubtitleTrack[]>(() => readTracks(player))
  const [active, setActive] = React.useState<SubtitleTrack | null>(() => readActive(player))

  React.useEffect(() => {
    const a = player.addListener('availableSubtitleTracksChange', ({ availableSubtitleTracks }) => setTracks(availableSubtitleTracks || []))
    const b = player.addListener('subtitleTrackChange', ({ subtitleTrack }) => setActive(subtitleTrack ?? null))
    return () => { a.remove(); b.remove() }
  }, [player])

  if (!tracks.length) return null

  const cycle = () => {
    let next: SubtitleTrack | null
    if (!active) {
      const want = String(t.language || '').toLowerCase().startsWith('ku') ? 'ckb' : String(t.language || '').toLowerCase()
      next = tracks.find(x => String(x.language || '').toLowerCase() === want) || tracks[0] || null
    } else {
      const i = tracks.findIndex(x => sameTrack(x, active))
      next = i >= 0 && i < tracks.length - 1 ? tracks[i + 1] : null
    }
    try {
      // eslint-disable-next-line react-hooks/immutability -- expo-video players are imperative native objects; subtitleTrack is selected by assignment
      player.subtitleTrack = next
    } catch { /* released player */ }
    setActive(next)
  }
  const code = active ? String(active.language || active.label || 'CC').toUpperCase() : 'CC'

  return (
    <Touchable
      onPress={cycle}
      feedback="dim"
      noAutoHitSlop
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={active ? `Captions: ${active.label || active.language}. Change captions` : 'Turn on captions'}
      style={[styles.cc, { top: space.md, borderColor: active ? t.colors.cta : 'rgba(255,255,255,0.7)', backgroundColor: active ? t.colors.cta : 'rgba(0,0,0,0.45)' }]}
    >
      <Text variant="micro" weight="700" color={active ? t.colors.textOnCta : '#FFFFFF'} align="center">{code}</Text>
    </Touchable>
  )
}

function readTracks(player: VideoPlayer): SubtitleTrack[] {
  try { return player.availableSubtitleTracks || [] } catch { return [] }
}
function readActive(player: VideoPlayer): SubtitleTrack | null {
  try { return player.subtitleTrack ?? null } catch { return null }
}
function sameTrack(a: SubtitleTrack, b: SubtitleTrack) {
  return (a.id && b.id) ? a.id === b.id : (a.language === b.language && a.label === b.label)
}

function VttCaptions({ player, videoId, bottomInset = 0 }: OverlayProps) {
  const t = useTheme()
  const [tracks, setTracks] = React.useState<CaptionTrack[]>([])
  const [active, setActive] = React.useState<CaptionTrack | null>(null)
  const [cues, setCues] = React.useState<Cue[]>([])
  const [line, setLine] = React.useState('')

  React.useEffect(() => {
    if (!videoId) return
    let alive = true
    listCaptions(String(videoId)).then(rows => { if (alive) setTracks(rows) }).catch(() => {})
    return () => { alive = false }
  }, [videoId])

  React.useEffect(() => {
    if (!active) return
    let alive = true
    loadCues(active).then(c => { if (alive) setCues(c) }).catch(() => { if (alive) setCues([]) })
    return () => { alive = false; setCues([]) }
  }, [active])

  React.useEffect(() => {
    if (!active || !cues.length) return
    const sub = player.addListener('timeUpdate', ({ currentTime }) => setLine(cueAt(cues, currentTime)))
    return () => { sub.remove(); setLine('') }
  }, [player, active, cues])

  if (!tracks.length) return null

  const cycle = () => {
    if (!active) { setActive(preferredTrack(tracks, t.language)); return }
    const i = tracks.findIndex(x => x.url === active.url)
    setActive(i >= 0 && i < tracks.length - 1 ? tracks[i + 1] : null)
  }

  return (
    <>
      {active && line ? (
        <View pointerEvents="none" style={[styles.cueWrap, { bottom: 72 + bottomInset }]}>
          <View style={styles.cue}>
            <Text variant="callout" color="#FFFFFF" align="center" accessibilityLiveRegion="polite">{line}</Text>
          </View>
        </View>
      ) : null}
      <Touchable
        onPress={cycle}
        feedback="dim"
        noAutoHitSlop
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={active ? `Captions: ${active.label}. Change captions` : 'Turn on captions'}
        style={[styles.cc, { top: space.md, borderColor: active ? t.colors.cta : 'rgba(255,255,255,0.7)', backgroundColor: active ? t.colors.cta : 'rgba(0,0,0,0.45)' }]}
      >
        <Text variant="micro" weight="700" color={active ? t.colors.textOnCta : '#FFFFFF'} align="center">
          {active ? active.language.toUpperCase() : 'CC'}
        </Text>
      </Touchable>
    </>
  )
}

const styles = StyleSheet.create({
  cueWrap: { position: 'absolute', start: space.lg, end: space.lg, alignItems: 'center' },
  cue: { backgroundColor: 'rgba(0,0,0,0.72)', paddingHorizontal: space.sm2, paddingVertical: space.xs, borderRadius: 6 },
  cc: {
    position: 'absolute', end: space.md, minWidth: 36, height: 26, paddingHorizontal: space.xs2,
    borderRadius: 6, borderWidth: 1, alignItems: 'center', justifyContent: 'center',
  },
})
