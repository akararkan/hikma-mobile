/* =========================================================
   The four typed-payload renderers: FILE, LOCATION, CONTACT
   and POLL.

   PollCard carries the one non-obvious rule in the set. Every
   poll write broadcasts `poll.updated` with a VIEWER-NEUTRAL
   aggregate — no `myVotes` — so merging a frame wholesale over
   local state wipes the viewer's own selection. The card
   therefore takes counts from the frame and keeps its own
   `myVotes`, and quiz answers stay hidden until `revealed`.
   ========================================================= */
import React from 'react'
import { Platform, StyleSheet, View } from 'react-native'
import * as Linking from '@/shared/device/linking'
import * as Clipboard from '@/shared/device/clipboard'
import { openResource } from '@/features/media/document/documentViewerBus'
import { withAlpha } from '@/shared/theme/colors'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { setback, shape, space } from '@/shared/theme/tokens'
import { Icon, LiveTag, NumericText, Text, Touchable, toast } from '@/shared/ui'
import { LiveLocationCard } from '@/features/messaging/components/LiveLocationCard'
import { formatCoords, mapsUrl } from '@/features/messaging/lib/liveLocation'
import { extOf, extTone, fileSizeLabel } from '@/features/messaging/components/format'
import { displayFileName, stripBidi } from '@/features/messaging/lib/fileDisplay'

/* ---------------------------------------------------------
   FILE
   --------------------------------------------------------- */

export function FileTile({
  media, fg, fgMuted, onPress, downloading, phase,
}: {
  media: any; fg: string; fgMuted: string; onPress?: () => void; downloading?: boolean
  /** Sender's own bubble while the attachment API is working: nothing is deliverable before READY. */
  phase?: 'uploading' | 'processing' | null
}) {
  const t = useTheme()
  /* The server sanitizes names, but older rows and forwarded copies can still carry direction overrides
     ("invoice\u202Egnp.exe" reads as "invoice exe.png"), so the UI strips them too. */
  const safeName = stripBidi(media?.fileName || '') || 'File'
  const ext = extOf(safeName)
  const toneKey = extTone(safeName)
  const tint = t.colors[toneKey]

  return (
    <Touchable
      onPress={onPress}
      disabled={!onPress}
      feedback="dim"
      noAutoHitSlop
      accessibilityLabel={`${safeName}, ${fileSizeLabel(media?.bytes)}`}
      /* The sunken document tile (web .ch-file): a quiet self-ink wash, so
         it recedes into whichever bubble side it sits on — grey inside
         incoming, lighter navy inside own. */
      style={[styles.fileRow, { backgroundColor: withAlpha(fg, 0.1) }]}
    >
      <View style={[styles.fileTile, { backgroundColor: tint }]}>
        <Text variant="micro" color={t.colors.textOnAccent} align="center" numberOfLines={1}>{ext}</Text>
      </View>
      <View style={styles.flex}>
        {/* Middle ellipsis keeps the extension visible; a file name is the one string where hiding the end is unsafe. */}
        <Text variant="subhead" color={fg} numberOfLines={1} ellipsizeMode="middle" align="auto">
          {displayFileName(safeName, 40)}
        </Text>
        <Text variant="micro" color={fgMuted} align="ui" style={{ marginTop: space.xxs }}>
          {phase ? 'Sending…' : `${ext} · ${fileSizeLabel(media?.bytes)}`}
        </Text>
      </View>
      <Icon name={downloading || phase ? 'hourglass' : 'download'} size={18} color={fgMuted} />
    </Touchable>
  )
}

/* ---------------------------------------------------------
   LOCATION

   No map tile: a static-map render needs a keyed provider this
   app does not ship. The card states the place and hands the
   coordinates to the OS map, which is the action anyone
   actually wants from a shared pin.
   --------------------------------------------------------- */

export function LocationCard({
  location, fg, fgMuted, width, mine,
}: { location: any; fg: string; fgMuted: string; width: number; mine?: boolean }) {
  const t = useTheme()
  if (!location) return null

  /* A LIVE share has no coordinates of its own: only the session handle. The card that follows the position lives
     in LiveLocationCard (polls, ages the value, handles stop/expiry). */
  if (location.live && location.sessionId) {
    return <LiveLocationCard sessionId={String(location.sessionId)} endsAt={location.endsAt} mine={!!mine} fg={fg} fgMuted={fgMuted} width={width} />
  }

  const hasPoint = Number.isFinite(location.latitude) && Number.isFinite(location.longitude)
  const open = () => {
    const { latitude, longitude, name } = location
    Linking.openURL(mapsUrl(latitude, longitude, name || undefined, Platform.OS)).catch(() => {})
  }
  const copy = async () => {
    await Clipboard.setStringAsync(formatCoords(location.latitude, location.longitude, 6))
    toast.ok('Coordinates copied')
  }

  return (
    <View style={{ width }}>
      <View style={[styles.mapPlate, { backgroundColor: t.colors.surfaceSunken, borderColor: t.colors.border }]}>
        <Icon name="location" size={30} color={t.colors.accentInk} filled />
        {location.live ? <LiveTag style={styles.liveTag} /> : null}
      </View>
      <Text variant="subhead" color={fg} align="auto" numberOfLines={1} style={{ marginTop: space.sm }}>
        {location.name || 'Shared location'}
      </Text>
      {location.address ? (
        <Text variant="micro" color={fgMuted} align="auto" numberOfLines={2} style={{ marginTop: space.xxs }}>
          {location.address}
        </Text>
      ) : null}
      {hasPoint ? (
        <Text variant="micro" color={fgMuted} align="ui" selectable style={{ marginTop: space.xxs }}>
          {formatCoords(location.latitude, location.longitude, location.approximate ? 3 : 5)}
          {location.approximate ? ' · Approximate location' : ''}
          {location.unverified ? ' · Unverified' : ''}
        </Text>
      ) : null}
      {hasPoint ? (
        <View style={{ flexDirection: 'row', gap: space.md, marginTop: space.xs2 }}>
          <Touchable onPress={open} feedback="dim" noAutoHitSlop accessibilityLabel="Open in maps">
            <Text variant="footnote" color={t.colors.accentInk} align="ui">Open in maps</Text>
          </Touchable>
          <Touchable onPress={() => void copy()} feedback="dim" noAutoHitSlop accessibilityLabel="Copy coordinates">
            <Text variant="footnote" color={t.colors.accentInk} align="ui">Copy coordinates</Text>
          </Touchable>
        </View>
      ) : null}
    </View>
  )
}

/* ---------------------------------------------------------
   CONTACT
   --------------------------------------------------------- */

export function ContactCard({
  contact, fg, fgMuted, onMessage, onSave,
}: { contact: any; fg: string; fgMuted: string; onMessage?: (userId: string) => void; onSave?: () => void }) {
  const t = useTheme()
  if (!contact) return null

  return (
    <View style={{ minWidth: 220 }}>
      <View style={styles.contactRow}>
        <View style={[styles.contactAvatar, { backgroundColor: t.colors.accentSoft }]}>
          <Icon name="person" size={20} color={t.colors.accentInk} filled />
        </View>
        <View style={styles.flex}>
          <Text variant="subhead" color={fg} numberOfLines={1}>{contact.fullName}</Text>
          {contact.phone ? (
            <Text variant="micro" color={fgMuted} align="ui" style={{ marginTop: space.xxs }}>{contact.phone}</Text>
          ) : null}
        </View>
      </View>
      {/* Buttons exist only when their handler does — an offer that cannot
          be accepted is noise (the poll card says the same about Retract). */}
      {(contact.userId && onMessage) || onSave ? (
        <View style={[styles.contactActions, { borderTopColor: fgMuted }]}>
          {contact.userId && onMessage ? (
            <Touchable onPress={() => onMessage(contact.userId)} feedback="dim" noAutoHitSlop style={styles.contactBtn}>
              <Text variant="footnote" color={t.colors.accentInk} align="center">Message</Text>
            </Touchable>
          ) : null}
          {onSave ? (
            <Touchable onPress={onSave} feedback="dim" noAutoHitSlop style={styles.contactBtn}>
              <Text variant="footnote" color={t.colors.accentInk} align="center">Save</Text>
            </Touchable>
          ) : null}
        </View>
      ) : null}
    </View>
  )
}

/* ---------------------------------------------------------
   POLL
   --------------------------------------------------------- */

export function PollCard({
  poll, fg, fgMuted, accent, width, busy, onVote, onRetract, onClose, canClose, onShowVoters,
}: {
  poll: any
  fg: string
  fgMuted: string
  accent: string
  width: number
  busy?: boolean
  onVote: (indexes: number[]) => void
  onRetract: () => void
  onClose?: () => void
  canClose?: boolean
  /** Named polls only: who voted for what. */
  onShowVoters?: () => void
}) {
  const t = useTheme()
  const [staged, setStaged] = React.useState<number[]>([])
  /* A clock for the deadline, kept in state (a render must not call Date.now()); re-read every 30 s while a deadline is pending. */
  const [pollNow, setPollNow] = React.useState(() => Date.now())
  const pending = !!poll?.closesAt && !poll?.closed
  React.useEffect(() => {
    if (!pending) return
    const id = setInterval(() => setPollNow(Date.now()), 30_000)
    return () => clearInterval(id)
  }, [pending])
  if (!poll) return null

  const multi = !!poll.allowsMultipleAnswers
  /* A deadline closes the poll for votes even before the server's next read says `closed`. */
  const deadlinePassed = !!poll.closesAt && new Date(poll.closesAt).getTime() <= pollNow
  const locked = !!poll.closed || deadlinePassed

  const toggle = (index: number) => {
    if (locked || busy) return
    if (!multi) { onVote([index]); return }
    setStaged(prev => (prev.includes(index) ? prev.filter(i => i !== index) : [...prev, index]))
  }

  return (
    <View style={{ width }}>
      <Text variant="bodyStrong" color={fg} align="auto">{poll.question}</Text>
      {poll.quiz ? (
        <Text variant="micro" color={fgMuted} align="ui" style={{ marginTop: space.xxs }}>Quiz · answers are final</Text>
      ) : null}

      <View style={{ marginTop: space.sm2, gap: space.sm }}>
        {poll.options.map((o: any) => {
          const chosen = o.mine || staged.includes(o.index)
          const correct = poll.revealed && poll.correctOptionIndex === o.index
          return (
            <Touchable
              key={o.index}
              onPress={() => toggle(o.index)}
              disabled={locked || !!busy}
              feedback="dim"
              noAutoHitSlop
              accessibilityState={{ selected: chosen }}
              style={styles.option}
            >
              <View style={styles.optionTop}>
                <View
                  style={[
                    styles.radio,
                    {
                      borderColor: chosen ? accent : fgMuted,
                      borderWidth: chosen ? 6 : 1.5,
                      borderRadius: multi ? 5 : 9,   /* a box for "pick several", a circle for "pick one" */
                    },
                  ]}
                />
                <Text variant="footnote" color={fg} align="auto" style={styles.flex}>{o.text}</Text>
                {correct ? <Icon name="check" size={14} color={t.colors.success} /> : null}
                {poll.revealed ? (
                  <NumericText variant="micro" color={fgMuted}>{o.pct}%</NumericText>
                ) : null}
              </View>
              {poll.revealed ? (
                <View style={[styles.track, { backgroundColor: fgMuted }]}>
                  <View style={{ width: `${o.pct}%`, height: '100%', borderRadius: 3, backgroundColor: correct ? t.colors.success : accent }} />
                </View>
              ) : null}
            </Touchable>
          )
        })}
      </View>

      {multi && staged.length && !locked ? (
        <Touchable onPress={() => { onVote(staged); setStaged([]) }} feedback="dim" noAutoHitSlop style={{ marginTop: space.sm }}>
          <Text variant="footnote" color={accent} align="ui">Vote ({staged.length})</Text>
        </Touchable>
      ) : null}

      <Text variant="micro" color={fgMuted} align="ui" style={{ marginTop: space.sm }}>
        {poll.totalVoters} {poll.totalVoters === 1 ? 'voter' : 'voters'} · {locked ? 'Final results' : poll.anonymous ? 'Anonymous' : 'Public'}
        {poll.closesAt && !locked ? ` · closes ${new Date(poll.closesAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}` : ''}
      </Text>

      {poll.revealed && poll.explanation ? (
        <Text variant="micro" color={fgMuted} align="auto" style={{ marginTop: space.xs }}>{poll.explanation}</Text>
      ) : null}

      <View style={styles.pollActions}>
        {!poll.anonymous && onShowVoters && poll.totalVoters > 0 ? (
          <Touchable onPress={onShowVoters} feedback="dim" noAutoHitSlop>
            <Text variant="micro" color={accent} align="ui">See who voted</Text>
          </Touchable>
        ) : null}
        {/* Retracting a quiz answer 400s by design, so the affordance is absent
            rather than disabled — an offer that cannot be accepted is noise. */}
        {poll.voted && !poll.quiz && !locked ? (
          <Touchable onPress={onRetract} feedback="dim" noAutoHitSlop>
            <Text variant="micro" color={accent} align="ui">Retract vote</Text>
          </Touchable>
        ) : null}
        {canClose && !locked && onClose ? (
          <Touchable onPress={onClose} feedback="dim" noAutoHitSlop>
            <Text variant="micro" color={accent} align="ui">Close poll</Text>
          </Touchable>
        ) : null}
      </View>
    </View>
  )
}

/* ---------------------------------------------------------
   LINK row — the gallery's Links tab.
   --------------------------------------------------------- */

export function LinkRow({ url, body, time, onPress }: { url: string; body?: string; time?: string; onPress?: () => void }) {
  const t = useTheme()
  const host = (() => {
    const m = /^https?:\/\/([^/?#]+)/i.exec(url)
    return m ? m[1].replace(/^www\./, '') : url
  })()

  return (
    <Touchable
      onPress={onPress ?? (() => { void openResource(url) })}
      feedback="tint"
      noAutoHitSlop
      style={[styles.linkRow, { borderBottomColor: t.colors.separator }]}
    >
      <View style={styles.flex}>
        <Text variant="subhead" weight="600" numberOfLines={1} align="ui">{host}</Text>
        {body ? (
          <Text variant="footnote" tone="muted" numberOfLines={2} align="auto" style={{ marginTop: space.xxs }}>{body}</Text>
        ) : null}
      </View>
      {time ? <Text variant="caption" tone="faint" align="ui">{time}</Text> : null}
    </Touchable>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  /* Web .ch-file: a 12pt padded plate, borderless. */
  fileRow: {
    flexDirection: 'row', alignItems: 'center', gap: space.sm2, minWidth: 210,
    paddingHorizontal: space.sm2, paddingVertical: space.sm,
    ...setback(shape.buttonLg), borderCurve: 'continuous',
  },
  /* The extension label makes this a text-bearing plate — chip setback.
     Portrait, like a little document (web .ch-file-ico 40×48). */
  fileTile: {
    width: 40, height: 48, alignItems: 'center', justifyContent: 'center',
    ...setback(shape.chip), borderCurve: 'continuous',
  },
  mapPlate: {
    height: 120, borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center', justifyContent: 'center',
    ...setback(shape.card), borderCurve: 'continuous',
  },
  liveTag: { position: 'absolute', top: 8, end: 8 },
  contactRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm2 },
  /* Icon-only avatar stand-in — a sanctioned circle. */
  contactAvatar: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  contactActions: { flexDirection: 'row', gap: space.xs, marginTop: space.sm, paddingTop: space.xs2, borderTopWidth: StyleSheet.hairlineWidth },
  contactBtn: { flex: 1, paddingVertical: space.xs },
  option: { gap: space.xs2 },
  optionTop: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  radio: { width: 18, height: 18 },
  track: { height: 4, borderRadius: 3, marginStart: 26, overflow: 'hidden' },
  pollActions: { flexDirection: 'row', gap: space.lg, marginTop: space.xs2 },
  linkRow: {
    flexDirection: 'row', alignItems: 'center', gap: space.md,
    paddingHorizontal: space.lg, paddingVertical: space.md2, borderBottomWidth: StyleSheet.hairlineWidth,
  },
})
