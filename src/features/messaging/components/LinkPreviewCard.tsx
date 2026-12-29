/* =========================================================
   A link preview under a text message.

   The SERVER fetches the page (SSRF-guarded, size/time-bounded,
   title + description + site only), so the site never sees the
   reader's address — which is also why the preview image is NOT
   fetched here: an <image> from the site would hand it over.
   Off when the user turned previews off, and never in a message
   request (the server answers 204 there; nothing is shown).
   ========================================================= */
import React from 'react'
import { Linking, StyleSheet, View } from 'react-native'
import { api } from '@/shared/api'
import { withAlpha } from '@/shared/theme/colors'
import { space } from '@/shared/theme/tokens'
import { Icon, Text, Touchable } from '@/shared/ui'
import { hostOf } from '@/features/messaging/lib/linkUrl'
import { useChatPrefsV2 } from '@/features/messaging/services/chatPrefsStore'
import type { LinkPreview } from '@/features/messaging/types/chatPlus'

/* One fetch per URL per app session (the server caches 24 h as well). `null` = known to have no preview. */
const cache = new Map<string, LinkPreview | null>()
const inflight = new Map<string, Promise<LinkPreview | null>>()

function fetchPreview(convId: string, url: string): Promise<LinkPreview | null> {
  const key = `${convId}|${url}`
  if (cache.has(key)) return Promise.resolve(cache.get(key) ?? null)
  let p = inflight.get(key)
  if (!p) {
    p = api.chatPlus.links.preview(convId, url)
      .then(r => { cache.set(key, r); return r })
      .catch(() => { cache.set(key, null); return null })
      .finally(() => { inflight.delete(key) })
    inflight.set(key, p)
  }
  return p
}

export const LinkPreviewCard = React.memo(function LinkPreviewCard({
  conversationId, url, fg, fgMuted, width,
}: { conversationId: string; url: string; fg: string; fgMuted: string; width: number }) {
  const prefs = useChatPrefsV2()
  const [preview, setPreview] = React.useState<LinkPreview | null>(() => cache.get(`${conversationId}|${url}`) ?? null)

  React.useEffect(() => {
    if (!prefs.linkPreviews || !conversationId) return
    let alive = true
    void fetchPreview(conversationId, url).then(p => { if (alive) setPreview(p) })
    return () => { alive = false }
  }, [conversationId, url, prefs.linkPreviews])

  if (!prefs.linkPreviews || !preview || (!preview.title && !preview.description)) return null

  return (
    <Touchable
      onPress={() => { void Linking.openURL(url).catch(() => {}) }}
      feedback="dim"
      noAutoHitSlop
      accessibilityRole="link"
      accessibilityLabel={`Link: ${preview.title || hostOf(url)}`}
      style={[styles.card, { width, backgroundColor: withAlpha(fg, 0.08), borderColor: withAlpha(fg, 0.16) }]}
    >
      <View style={styles.row}>
        <Icon name="link" size={14} color={fgMuted} />
        <Text variant="micro" color={fgMuted} align="ui" numberOfLines={1} style={styles.flex}>{preview.siteName || hostOf(url)}</Text>
      </View>
      {preview.title ? <Text variant="subhead" weight="600" color={fg} align="auto" numberOfLines={2}>{preview.title}</Text> : null}
      {preview.description ? <Text variant="footnote" color={fgMuted} align="auto" numberOfLines={3}>{preview.description}</Text> : null}
    </Touchable>
  )
})

const styles = StyleSheet.create({
  card: { padding: space.sm2, gap: space.xxs, borderWidth: StyleSheet.hairlineWidth, marginTop: space.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  flex: { flex: 1 },
})
