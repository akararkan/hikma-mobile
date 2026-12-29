/* =========================================================
   Hold-to-record.

   The recorder lives behind a hook so the composer can own the
   gesture (which has to be attached to the mic button itself)
   while the overlay stays a dumb renderer.

   The 10Hz poll is caged. useAudioRecorderState runs a native
   getStatus() per tick with NO idle gating, so it lives in
   `engine` — a null-rendering element the hook hands back and
   the consumer mounts only while a recording is active. An idle
   composer costs zero native wakeups; finish() reads the
   duration off the recorder's own sync getStatus() instead of
   the polled state.

   The waveform is sampled from the recorder's own metering at
   ~10Hz for the live bars and the draft. Receivers get the
   server's own measurement instead: the attachment pipeline
   decodes the audio, measures its real length and 64 peaks, and
   sends them as Base64 (parsed in features/media/lib/waveform).

   Mono, 64 kbps AAC: the server re-encodes every voice note to
   mono ~48 kbps anyway, so the stereo 128 kbps preset only made
   the upload twice as big and the send slower, for no gain a
   listener could hear.
   ========================================================= */
import React from 'react'
import { AppState, StyleSheet, View } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated'
import {
  RecordingPresets, getRecordingPermissionsAsync, requestRecordingPermissionsAsync, setAudioModeAsync,
  useAudioRecorder, useAudioRecorderState,
} from '@/shared/device/audio'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Icon, Text, Touchable, fireHaptic, toast } from '@/shared/ui'
import { useBusy } from '@/shared/update/useBusy'
import { durationLabel } from '@/features/messaging/components/format'
import { isTooShort, voicePhase } from '@/features/messaging/lib/chatLimits'

export interface RecordingResult {
  uri: string
  name: string
  type: string
  durationMs: number
  waveform: string
  /** Nothing audible was captured — the preview offers "No sound recorded. Try again?". */
  silent?: boolean
  /** BF1: send as a view-once voice message (chosen on the preview bar). */
  viewOnce?: boolean
}

/** Why a recording ended without the user pressing send. The composer keeps the take as a DRAFT in every case. */
export type AutoStopReason = 'limit' | 'background' | 'interrupted'

/** Mic permission states that need words before (or instead of) the system prompt. */
export type MicIssue = 'explain' | 'denied' | 'blocked' | null

type Recorder = ReturnType<typeof useAudioRecorder>

/* Module-level, NOT state: chatVoicePlayer reads this to refuse playback while
   the mic is live — on iOS any audio-mode write from the player carries an
   implicit allowsRecording:false, which force-stops a recorder mid-capture.
   A plain flag keeps the dependency one-way: the player imports this file,
   never the reverse. */
let recordingLive = false
export const isRecordingLive = () => recordingLive

/** Metering is dBFS (-160…0). Fold it into 0-35 and base-36 it, which is the
 *  compact one-char-per-sample encoding the media adapter reads back. */
function packSample(db: number | undefined): string {
  const v = Math.max(0, Math.min(1, ((db ?? -60) + 60) / 60))
  return Math.round(v * 35).toString(36)
}

export function useVoiceRecorder(opts: { onAutoStop?: (result: RecordingResult | null, reason: AutoStopReason) => void } = {}) {
  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, numberOfChannels: 1, bitRate: 64000, isMeteringEnabled: true })

  const [active, setActive] = React.useState(false)
  useBusy('recording', active)   // no update prompt over a recording (docs/update/BRIEF.md 4.8)
  const [locked, setLocked] = React.useState(false)
  const [paused, setPaused] = React.useState(false)
  const [issue, setIssue] = React.useState<MicIssue>(null)
  const [tick, setTick] = React.useState<{ seconds: number; meter?: number }>({ seconds: 0, meter: undefined })
  const samples = React.useRef<string[]>([])
  const cancelled = React.useRef(false)
  const pausedRef = React.useRef(false)
  const activeRef = React.useRef(false)
  const autoStopping = React.useRef(false)
  const explained = React.useRef(false)
  /** Why the last finish() produced nothing: a slip of the thumb ('short') or a deliberate cancel. */
  const lastEnd = React.useRef<'short' | 'cancelled' | null>(null)
  const onAutoStop = React.useRef(opts.onAutoStop)
  React.useEffect(() => { onAutoStop.current = opts.onAutoStop })
  /* onSample (below) needs autoStop, which needs finish — declared later; the ref breaks the cycle. */
  const autoStopRef = React.useRef<((reason: AutoStopReason) => Promise<void>) | null>(null)

  /* Fed by the engine on its poll tick, so the bars and the timer never
     disagree about how long the recording is. */
  const onSample = React.useCallback((durationMillis: number, metering?: number) => {
    samples.current.push(packSample(metering))
    if (samples.current.length > 400) samples.current.shift()
    setTick({ seconds: durationMillis / 1000, meter: metering })
    /* The 15-minute ceiling (spec §3.1): stop by itself, keep the take as a draft and let the user decide. */
    if (!autoStopping.current && voicePhase(durationMillis).phase === 'limit') void autoStopRef.current?.('limit')
  }, [])

  const start = React.useCallback(async () => {
    /* Permission, in words first (spec §3.2): the system prompt is asked ONCE, after the user has been told why. */
    const cur = await getRecordingPermissionsAsync().catch(() => null)
    if (cur && !cur.granted) {
      if (!cur.canAskAgain) { setIssue('blocked'); return false }
      if (!explained.current && cur.status !== 'denied') { setIssue('explain'); return false }
    }
    const perm = cur?.granted ? cur : await requestRecordingPermissionsAsync()
    if (!perm.granted) {
      setIssue(perm.canAskAgain ? 'denied' : 'blocked')
      return false
    }
    /* Claimed BEFORE the mode write: from here until finish() releases it,
       the playback host must keep its hands off the audio session. */
    recordingLive = true
    try {
      /* Without this the recording is silent on iOS when the app has been
         playing audio — the session is still in playback-only mode. */
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true })
      samples.current = []
      cancelled.current = false
      autoStopping.current = false
      pausedRef.current = false
      lastEnd.current = null
      setLocked(false)
      setPaused(false)
      setTick({ seconds: 0, meter: undefined })
      activeRef.current = true
      setActive(true)
      await recorder.prepareToRecordAsync()
      recorder.record()
    } catch {
      /* prepareToRecordAsync throws whenever iOS cannot configure the session
         — classically during a phone call. Take the overlay straight back
         down and say so; a dead 0:00 recording is worse than no recording. */
      recordingLive = false
      activeRef.current = false
      setActive(false)
      setLocked(false)
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {})
      toast.warn('Could not start recording — the microphone is busy.')
      return false
    }
    fireHaptic('medium')
    return true
  }, [recorder])

  const finish = React.useCallback(async (): Promise<RecordingResult | null> => {
    /* A sync JSI read, taken BEFORE stop() — with no idle poll there is no
       polled state to fall back on, and after stop() the value is gone. */
    let durationMs = 0
    try { durationMs = recorder.getStatus().durationMillis } catch { /* released */ }
    const waveform = samples.current.join('')
    activeRef.current = false
    pausedRef.current = false
    setActive(false)
    setLocked(false)
    setPaused(false)
    try { await recorder.stop() } catch { /* already stopped */ }
    /* playsInSilentMode rides along explicitly: left to the iOS Record
       defaults it resets to false, dropping the session to ambient — and the
       next voice note the mute switch silences reads as "broken". */
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {})
    recordingLive = false
    const uri = recorder.uri
    if (cancelled.current) { lastEnd.current = 'cancelled'; return null }
    if (!uri || isTooShort(durationMs)) { lastEnd.current = 'short'; return null }
    lastEnd.current = null
    /* Metering is dBFS folded into 0–35 per sample; a take whose loudest sample never rose above the floor is silence. */
    const loudest = waveform ? Math.max(...waveform.split('').map(ch => parseInt(ch, 36) || 0)) : 0
    return {
      uri,
      name: `voice-${Date.now()}.m4a`,
      type: 'audio/mp4',
      durationMs,
      waveform,
      silent: loudest <= 1,
    }
  }, [recorder])

  const cancel = React.useCallback(async () => {
    cancelled.current = true
    fireHaptic('warning')
    await finish()
  }, [finish])

  /** Stop on our own (limit / background / interruption) and hand the take back as a draft. */
  const autoStop = React.useCallback(async (reason: AutoStopReason) => {
    if (autoStopping.current || !activeRef.current) return
    autoStopping.current = true
    const result = await finish()
    onAutoStop.current?.(result, reason)
  }, [finish])
  React.useEffect(() => { autoStopRef.current = autoStop })

  const pause = React.useCallback(() => {
    if (!activeRef.current || pausedRef.current) return
    try { recorder.pause(); pausedRef.current = true; setPaused(true); fireHaptic('light') } catch { /* not recording */ }
  }, [recorder])

  const resume = React.useCallback(() => {
    if (!activeRef.current || !pausedRef.current) return
    try { recorder.record(); pausedRef.current = false; setPaused(false); fireHaptic('light') } catch { /* released */ }
  }, [recorder])

  /* A recording NEVER continues in the background (spec §3.2: "do not keep recording secretly"): leaving the app
     stops it and keeps the take as a draft. */
  React.useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      if (state !== 'active' && activeRef.current) void autoStop('background')
    })
    return () => sub.remove()
  }, [autoStop])

  /* The engine reports the native recorder stopping on its own — a phone call, an alarm, another app taking the
     microphone, a headset change that dropped the route. Not a pause the user asked for → keep it as a draft. */
  const onInterrupted = React.useCallback(() => {
    if (activeRef.current && !pausedRef.current) void autoStop('interrupted')
  }, [autoStop])

  /* Rendered by the consumer, null while idle: the poll's lifetime is exactly
     the recording's. */
  const engine = active ? <RecorderEngine recorder={recorder} onSample={onSample} onInterrupted={onInterrupted} paused={paused} /> : null

  return {
    active, locked, setLocked, paused,
    seconds: tick.seconds,
    meter: tick.meter,
    start, finish, cancel, pause, resume,
    engine,
    /** 'short' = discarded for being under a second; the composer shows the hint. */
    lastEnd: () => lastEnd.current,
    /** Mic permission needs words: 'explain' (before the system prompt), 'denied', 'blocked' (→ Settings). */
    issue,
    clearIssue: () => setIssue(null),
    /** The user read the explanation: the next hold asks the system for the microphone. */
    markExplained: () => { explained.current = true; setIssue(null) },
  }
}

/** The only mounted consumer of useAudioRecorderState — its setInterval hits
 *  native getStatus() every 100ms with no gating on isRecording, so this
 *  component's lifetime IS the gate. Renders nothing. */
function RecorderEngine({ recorder, onSample, onInterrupted, paused }: {
  recorder: Recorder
  onSample: (durationMillis: number, metering?: number) => void
  onInterrupted: () => void
  paused: boolean
}) {
  const state = useAudioRecorderState(recorder, 100)
  const wasRecording = React.useRef(false)

  React.useEffect(() => {
    if (!state.isRecording) return
    wasRecording.current = true
    onSample(state.durationMillis, state.metering)
  }, [state.isRecording, state.durationMillis, state.metering, onSample])

  /* isRecording true → false while the user did NOT pause: the system took the microphone. */
  React.useEffect(() => {
    if (state.isRecording || !wasRecording.current || paused) return
    wasRecording.current = false
    onInterrupted()
  }, [state.isRecording, paused, onInterrupted])

  return null
}

/* ---------------------------------------------------------
   The overlay that replaces the composer while recording.
   --------------------------------------------------------- */

const BARS = 28

export function RecordingOverlay({
  seconds, meter, locked, paused = false, slide, onCancel, onSend, onPause, onResume, onStop,
}: {
  seconds: number
  meter?: number
  locked: boolean
  /** Hands-free recording held (the timer stops; Resume carries on). */
  paused?: boolean
  /** 0…1 shared value — how far towards the cancel threshold the finger has
   *  travelled. Read on the UI thread; tap-first consumers omit it. */
  slide?: SharedValue<number>
  onCancel: () => void
  onSend: () => void
  onPause?: () => void
  onResume?: () => void
  /** Stop and open the preview bar (listen / re-record / delete / send). */
  onStop?: () => void
}) {
  const t = useTheme()
  const c = t.colors
  /* The last 30 seconds before the 15-minute ceiling show a countdown (spec §3.1). */
  const phase = voicePhase(seconds * 1000)
  const [bars, setBars] = React.useState<number[]>(() => Array(BARS).fill(0.12))

  /* The entering bar's height, ridden by ONE Animated.View parked in the last
     slot (its key never changes, so the element survives every shift). Each
     tick ramps it from wherever the previous sample left it to the new one —
     120ms against the 100ms poll, so the meter reads liquid, not steppy. The
     ramp collapses to a cut under reduced motion. */
  const lastH = useSharedValue(0.12)
  const reduce = t.prefs.reducedMotion

  React.useEffect(() => {
    const v = Math.max(0.12, Math.min(1, ((meter ?? -60) + 60) / 60))
    // eslint-disable-next-line react-hooks/set-state-in-effect -- appends one live meter sample per recorder status tick (an external subscription)
    setBars(prev => [...prev.slice(1), v])
    lastH.value = reduce ? v : withTiming(v, { duration: 120 })
  }, [meter, seconds, reduce, lastH])

  /* scaleY, not height. The bar is full-height in layout and only ever scaled,
     because an animated height on a flex child relayouts all 28 bars on every
     frame of the ramp — 60fps of row layout underneath a live microphone poll.
     The origin is deliberately the DEFAULT centre, not 'bottom': the static
     bars are centred by `alignItems: 'center'`, so a bottom-anchored last bar
     would be the one that jumps. The bars are square, so a scale never warps a
     corner and this can stay a scale. */
  const lastBar = useAnimatedStyle(() => ({
    transform: [{ scaleY: Math.max(0, Math.min(1, lastH.value)) }],
  }))

  /* Derived on the UI thread: the finger's travel never costs a JS render. */
  const hint = useAnimatedStyle(() => ({ opacity: slide ? 1 - slide.value * 0.8 : 1 }))

  return (
    <View style={[styles.overlay, { backgroundColor: c.surface, borderTopColor: c.separator }]}>
      <View style={[styles.recDot, { backgroundColor: paused ? c.textFaint : c.liveDot, opacity: paused || seconds % 1 < 0.5 ? 1 : 0.35 }]} />
      <Text variant="footnote" tone="danger" align="ui" style={styles.timer}>{durationLabel(seconds * 1000)}</Text>
      {phase.phase === 'countdown' ? (
        <Text variant="micro" tone="danger" align="ui" accessibilityLiveRegion="polite">{`${phase.secondsLeft}s left`}</Text>
      ) : null}

      <View style={styles.bars}>
        {bars.map((v, i) => (
          i === bars.length - 1
            ? <Animated.View key={i} style={[{ flex: 1, height: '100%', borderRadius: 1, backgroundColor: c.textFaint }, lastBar]} />
            : <View key={i} style={{ flex: 1, height: `${Math.round(v * 100)}%`, borderRadius: 1, backgroundColor: c.textFaint }} />
        ))}
      </View>

      {locked ? (
        <>
          <Touchable onPress={onCancel} feedback="dim" noAutoHitSlop accessibilityLabel="Delete recording" style={styles.btn}>
            <Icon name="trash" size={20} color={c.danger} />
          </Touchable>
          {onPause && onResume ? (
            <Touchable
              onPress={paused ? onResume : onPause}
              feedback="dim"
              noAutoHitSlop
              accessibilityLabel={paused ? 'Resume recording' : 'Pause recording'}
              style={styles.btn}
            >
              <Icon name={paused ? 'mic' : 'pause'} size={20} color={c.accentInk} />
            </Touchable>
          ) : null}
          {onStop ? (
            <Touchable onPress={onStop} feedback="dim" noAutoHitSlop accessibilityLabel="Stop and review" style={styles.btn}>
              <Icon name="check" size={20} color={c.accentInk} />
            </Touchable>
          ) : null}
          <Touchable
            onPress={onSend}
            feedback="scale"
            /* 36pt disc: the opt-out stays, but a missed tap here throws away
               a take the user cannot get back — 4 is ⌈(44−36)/2⌉. */
            noAutoHitSlop
            hitSlop={4}
            accessibilityLabel="Send voice message"
            style={[styles.send, { backgroundColor: c.accent }]}
          >
            <Icon name="send" size={17} color={c.textOnAccent} filled />
          </Touchable>
        </>
      ) : (
        <Animated.View style={[styles.slideHint, hint]}>
          <Icon name={t.isRTL ? 'forward' : 'back'} size={13} color={c.textMuted} />
          <Text variant="caption" tone="muted" align="ui">Slide to cancel</Text>
        </Animated.View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  overlay: {
    flexDirection: 'row', alignItems: 'center', gap: space.sm2,
    height: 52, paddingHorizontal: space.md2, borderTopWidth: StyleSheet.hairlineWidth,
  },
  recDot: { width: 9, height: 9, borderRadius: 5 },
  timer: { minWidth: 42 },
  bars: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 1.5, height: 24 },
  slideHint: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  btn: { padding: space.xs2 },
  send: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
})
