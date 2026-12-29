/* =========================================================
   Photos: alt text, and removing ONE photo.

   Narrowed on 2026-12-30 (post-actions BRIEF 5.1, decision D3): a
   published post's files never change. This screen used to add,
   reorder and replace media; those are GONE. What is left:

     alt text   per row, committed through replaceAll (the contract
                has no per-row PATCH and wants the whole desired
                state, not a diff) — same rows, same order, same
                files, only `altText` differs;
     remove     ONE row at a time, never the last: "A post needs at
                least one photo. Delete the post instead."

   Rows stay RAW (services/posts.js explains why): replaceAll
   round-trips them verbatim, so URLs are absolutized with
   assetUrl at render time only, never in state.

   Posts published with four or fewer attachments carry them inline
   and have NO carousel rows: the edit screen removes a photo there
   (PATCH removeMediaId), and this screen says so.
   ========================================================= */
import React from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Image } from 'expo-image'
import { api, assetUrl, errorText, isNotFound } from '@/shared/api'
import { useAuth } from '@/shared/session/AuthContext'
import { useAsync } from '@/shared/hooks/useAsync'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import {
  ActionSheet, Button, Callout, ConfirmSheet, EmptyState, ErrorState, Field, Header,
  Icon, Screen, Sheet, Skeleton, Text, Touchable, useSheetState,
} from '@/shared/ui'
import { canEditContent } from '@/shared/lib/roles'
import { canRemovePhoto } from '../lib/postEdit'
import { usePostText } from '../hooks/usePostText'
import type { PostView } from '@/features/feeds/components/types'

const ROW_HEIGHT = 72

/** One raw `media_by_post` row, exactly as the list endpoint returns it. */
interface AlbumRow {
  postId: string
  sortOrder: number
  mediaId: string
  mediaType: string
  url: string
  thumbnailUrl: string | null
  s3Key: string | null
  durationSeconds: number | null
  fileSizeBytes: number | null
  mimeType: string | null
  altText: string | null
}

const mmss = (s: number) => {
  const sec = Math.max(0, Math.round(s))
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`
}

function rowLabel(row: AlbumRow): string {
  const kind = row.mediaType === 'VIDEO' ? 'Video' : row.mediaType === 'AUDIO' ? 'Audio' : 'Photo'
  return row.durationSeconds ? `${kind} · ${mmss(row.durationSeconds)}` : kind
}

export default function EditAlbumScreen() {
  const t = useTheme()
  const c = t.colors
  const router = useRouter()
  const { t: tx } = usePostText()
  const { id } = useLocalSearchParams<{ id: string }>()
  const { user } = useAuth()

  /* The post row is here for the ownership belt; the album is its own read —
     inline attachments on the post and carousel rows are different tables. */
  const post = useAsync<PostView>(() => api.posts.get(id), { enabled: !!id, deps: [id] })
  const album = useAsync<AlbumRow[]>(() => api.posts.media.list(id), { enabled: !!id, deps: [id] })

  const [rows, setRows] = React.useState<AlbumRow[]>([])
  const [busy, setBusy] = React.useState<string | null>(null)
  const [notice, setNotice] = React.useState<string | null>(null)
  const [altDraft, setAltDraft] = React.useState('')
  const rowMenu = useSheetState<AlbumRow>()
  const altSheet = useSheetState<AlbumRow>()
  const confirmRemove = useSheetState<AlbumRow>()

  // eslint-disable-next-line react-hooks/set-state-in-effect -- derives local state from [album.data]; the update must follow that change, so it runs in the effect
  React.useEffect(() => { if (album.data) setRows(album.data) }, [album.data])

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key)
    setNotice(null)
    try { await fn() } catch (e: any) { setNotice(errorText(e)) } finally { setBusy(null) }
  }

  /** replaceAll answers with the fresh ordered read — it IS the new state. */
  const reseed = (fresh: AlbumRow[]) => {
    setRows(fresh)
    album.setData(fresh)
  }

  const remove = (row: AlbumRow) => run('remove', async () => {
    /* sortOrder rides along because (postId, sortOrder, mediaId) is the full
       primary key — and it is server-truthful here: every alt-text save
       reseeds from the PUT response. */
    await api.posts.media.remove(id, row.mediaId, row.sortOrder)
    const next = rows.filter(r => r.mediaId !== row.mediaId)
    setRows(next)
    album.setData(next)
    confirmRemove.close()
  })

  const saveAlt = () => {
    const target = altSheet.payload
    if (!target) return
    void run('alt', async () => {
      /* No per-row PATCH exists — alt text commits through replaceAll, which
         wants the full desired state, not a diff. */
      const next = rows.map(r => (r.mediaId === target.mediaId ? { ...r, altText: altDraft.trim() || null } : r))
      reseed(await api.posts.media.replaceAll(id, next))
      altSheet.close()
    })
  }

  if (post.error && isNotFound(post.error)) {
    return (
      <Screen>
        <Header back title="Photos" />
        <EmptyState
          icon="search"
          title={tx('post.unavailable')}
          actionLabel={tx('post.goBack')}
          onAction={() => router.back()}
        />
      </Screen>
    )
  }

  /* The entry point already gates on ownership; this is the belt for the deep
     link that slipped through — every mutation is author-only (media.md). */
  const notAuthor = !!post.data && !canEditContent(user, post.data)
  if (notAuthor) {
    return (
      <Screen>
        <Header back title="Photos" />
        <EmptyState
          icon="lock"
          title={tx('post.cantEditTitle')}
          message={tx('post.cantEditBody')}
          actionLabel={tx('post.goBack')}
          onAction={() => router.back()}
        />
      </Screen>
    )
  }

  const loading = post.loading || album.loading
  const inlineOnly = !loading && !album.error && !rows.length && !!post.data?.media?.length

  return (
    <Screen>
      <Header back title="Photos" />

      {loading ? (
        <View style={styles.skeleton}>
          {[0, 1, 2, 3].map(i => <Skeleton key={i} height={ROW_HEIGHT - 12} radius={12} />)}
        </View>
      ) : album.error ? (
        <ErrorState error={album.error} onRetry={() => { void album.reload() }} />
      ) : (
        <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
          {notice ? <Callout tone="danger" style={styles.note}>{notice}</Callout> : null}

          {inlineOnly ? (
            <Callout tone="neutral" style={styles.note}>
              {tx('post.mediaLocked')}
            </Callout>
          ) : null}

          {rows.map((row, i) => (
            <View key={row.mediaId} style={{ height: ROW_HEIGHT, justifyContent: 'center', backgroundColor: c.bg }}>
              <View style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.separator }]}>
                <RowThumb row={row} />
                <View style={styles.flex}>
                  <Text variant="subhead" weight="600" numberOfLines={1}>{rowLabel(row)}</Text>
                  <Text variant="footnote" tone={row.altText ? 'muted' : 'faint'} numberOfLines={1} align="ui">
                    {row.altText || 'No alt text'}
                  </Text>
                </View>
                <Touchable
                  onPress={() => rowMenu.open(row)}
                  feedback="dim"
                  accessibilityLabel="More"
                  style={styles.moreBtn}
                >
                  <Icon name="more" size={18} color={c.textMuted} />
                </Touchable>
              </View>
            </View>
          ))}
        </ScrollView>
      )}

      <ActionSheet
        visible={rowMenu.visible}
        onClose={rowMenu.close}
        actions={[
          {
            label: 'Edit alt text',
            icon: 'edit',
            onPress: () => {
              const row = rowMenu.payload
              if (!row) return
              setAltDraft(row.altText || '')
              altSheet.open(row)
            },
          },
          {
            label: tx('post.removeImage'),
            icon: 'trash',
            destructive: true,
            onPress: () => {
              if (!rowMenu.payload) return
              /* Never the last one: say so and point at deleting the post. */
              if (!canRemovePhoto(rows.length)) { setNotice(tx('post.cantRemoveLast')); return }
              confirmRemove.open(rowMenu.payload)
            },
          },
        ]}
      />

      <Sheet visible={altSheet.visible} onClose={altSheet.close} title="Alt text">
        <View style={styles.altBody}>
          <Field
            value={altDraft}
            onChangeText={setAltDraft}
            placeholder="Describe this for people using a screen reader"
            maxLength={255}
            multiline
            minHeight={80}
          />
          <Button label={tx('post.save')} block loading={busy === 'alt'} disabled={!!busy} onPress={saveAlt} />
        </View>
      </Sheet>

      <ConfirmSheet
        visible={confirmRemove.visible}
        onClose={confirmRemove.close}
        title={tx('post.removeImageConfirm')}
        message="The post loses it immediately, for everyone."
        confirmLabel={tx('post.removeImage')}
        cancelLabel={tx('post.cancel')}
        destructive
        initialFocus="cancel"
        loading={busy === 'remove'}
        onConfirm={() => { if (confirmRemove.payload) void remove(confirmRemove.payload) }}
      />
    </Screen>
  )
}

/* ---------------------------------------------------------
   One thumbnail. Videos prefer their poster; a video with no
   poster and audio get an icon tile — never a broken <Image>.
   URLs absolutize HERE, at render, so state stays raw.
   --------------------------------------------------------- */

function RowThumb({ row }: { row: AlbumRow }) {
  const t = useTheme()
  const c = t.colors
  const uri = row.mediaType === 'VIDEO'
    ? (row.thumbnailUrl ? assetUrl(row.thumbnailUrl) : null)
    : assetUrl(row.thumbnailUrl || row.url)

  return (
    <View style={[styles.thumb, { borderRadius: t.radius.sm, backgroundColor: c.surfaceSunken }]}>
      {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" transition={120} /> : null}
      {row.mediaType !== 'IMAGE' ? (
        <View style={[styles.playChip, { backgroundColor: c.overlayChip }]}>
          <Icon name="play" size={12} color={c.overlayText} filled />
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  skeleton: { padding: space.lg, gap: space.md },
  body: { padding: space.lg, paddingBottom: 60 },
  note: { marginBottom: space.md2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, height: ROW_HEIGHT, paddingEnd: space.xxs },
  thumb: { width: 52, height: 52, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  playChip: {
    position: 'absolute', bottom: 4, end: 4, width: 20, height: 20, borderRadius: 10,
    alignItems: 'center', justifyContent: 'center',
  },
  moreBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  altBody: { paddingHorizontal: space.xl, paddingBottom: space.lg, gap: space.md },
})
