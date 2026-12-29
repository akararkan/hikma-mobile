/* =========================================================
   The optional cover image on Ask / Edit.

   Pick (gallery or camera) → crop to 16:9 (the card's shape, with
   the existing CropSheet) → a live preview drawn by the SAME
   component the feed card uses → Replace / Remove. Nothing is
   uploaded here: the screen uploads the draft through the media
   asset flow when the user posts (see coverUpload.ts) and shows
   the progress; the question then carries only `coverMediaId`.

   The picker only ever hands the screen a plain draft; the screen
   decides when to upload. `existing` is the cover already on the
   server (Edit); `removed` says the owner dropped it.
   ========================================================= */
import React from 'react'
import { useTranslation } from 'react-i18next'
import { StyleSheet, View } from 'react-native'
import * as ImagePicker from '@/shared/device/image-picker'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Button, Icon, Text, Touchable, toast } from '@/shared/ui'
import { checkAssets } from '@/features/media/services/fileMeta'
import { prepareUpload, type PickedAsset } from '@/features/media/services/mediaTier'
import { CropSheet, type CropResult } from '@/features/posts/components/CropSheet'
import { QuestionCover } from '@/features/qna/components/QuestionCover'
import type { QuestionCover as Cover } from '@/features/qna/components/types'
import { COVER_RATIO, coverDrawable, coverNotice, isCardShaped } from '@/features/qna/lib/qnaView'

/** What the user picked and cropped — not uploaded yet. */
export interface CoverDraft {
  uri: string
  width: number | null
  height: number | null
  mimeType: string | null
  fileName: string | null
}

export interface CoverPickerProps {
  draft: CoverDraft | null
  onDraft: (d: CoverDraft | null) => void
  /** The cover already stored on the server (Edit only). */
  existing?: Cover | null
  /** Edit: the owner removed the stored cover (applied on Save). */
  removed?: boolean
  onRemoveExisting?: (removed: boolean) => void
  disabled?: boolean
  /** 0..1 while the upload runs; null when idle. */
  progress?: number | null
}

export function CoverPicker({
  draft, onDraft, existing, removed, onRemoveExisting, disabled, progress,
}: CoverPickerProps) {
  const { t: tr } = useTranslation()
  const t = useTheme()
  const c = t.colors
  const [cropUri, setCropUri] = React.useState<string | null>(null)
  const [cropSource, setCropSource] = React.useState<PickedAsset | null>(null)

  const showExisting = !draft && coverDrawable(existing) && !removed

  const adopt = React.useCallback((a: { uri: string; width?: number | null; height?: number | null; mimeType?: string | null; fileName?: string | null }) => {
    onDraft({
      uri: a.uri, width: a.width ?? null, height: a.height ?? null,
      mimeType: a.mimeType ?? 'image/jpeg', fileName: a.fileName ?? 'cover.jpg',
    })
  }, [onDraft])

  const pick = async (fromCamera: boolean) => {
    if (disabled) return
    try {
      const res = fromCamera
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, selectionLimit: 1 })
      if (res.canceled || !res.assets?.length) return
      const { ok, rejected } = checkAssets(res.assets as never[], 'qna')
      if (rejected.length) { toast.warn(tr('qna.cover.rejectedReason', { reason: rejected[0].reason })); return }
      /* prepareUpload honours the user's media tier before the bytes leave the phone. */
      const picked = await prepareUpload(ok[0] as unknown as PickedAsset)
      const w = picked.width ?? null
      const h = picked.height ?? null
      if (w && h && isCardShaped(w, h)) { adopt(picked); return }   // already the card's shape
      setCropSource(picked)
      setCropUri(picked.uri)
    } catch {
      toast.error(tr('qna.cover.couldNotOpen'))
    }
  }

  const onCropped = (r: CropResult) => {
    setCropUri(null)
    adopt({ uri: r.uri, width: r.width, height: r.height, mimeType: cropSource?.mimeType ?? 'image/jpeg', fileName: cropSource?.fileName ?? 'cover.jpg' })
    setCropSource(null)
  }

  /* The preview is drawn by the card's own renderer, so there is no "looks different after posting". */
  const previewCover: Cover | null = draft
    ? { mediaId: null, url: draft.uri, width: draft.width, height: draft.height, aspectRatio: COVER_RATIO, blurHash: null, thumbhash: null, dominantColor: null, variants: null, status: null }
    : showExisting ? existing! : null

  return (
    <View>
      <Text variant="caption" tone="muted" align="ui" style={styles.label}>{tr('qna.cover.label')}</Text>

      {existing && !draft && coverNotice(existing.status, true) === 'rejected' ? (
        <Text variant="footnote" tone="danger" align="ui" style={{ marginBottom: space.sm }}>
          {tr('qna.cover.rejectedNote')}
        </Text>
      ) : null}

      {previewCover ? (
        <View>
          <View style={[styles.frame, { borderRadius: t.radius.lg, borderColor: c.border }]}>
            <QuestionCover cover={previewCover} use="feed" ratio={COVER_RATIO} localUri={draft?.uri ?? null} isOwner />
            {progress != null ? (
              <View style={[styles.progressTrack, { backgroundColor: c.overlayChip }]}>
                <View style={{ width: `${Math.round(Math.max(0.04, Math.min(1, progress)) * 100)}%`, height: 4, backgroundColor: c.overlayText }} />
              </View>
            ) : null}
          </View>
          <View style={styles.actions}>
            <Button label={tr('qna.cover.replace')} icon="gallery" variant="secondary" size="sm" disabled={disabled} onPress={() => void pick(false)} />
            <Button label={tr('qna.cover.camera')} icon="camera" variant="secondary" size="sm" disabled={disabled} onPress={() => void pick(true)} />
            <View style={styles.spacer} />
            <Button
              label={tr('qna.cover.remove')} icon="trash" variant="ghost" size="sm" disabled={disabled}
              onPress={() => { if (draft) onDraft(null); else onRemoveExisting?.(true) }}
            />
          </View>
          {progress != null ? (
            <Text variant="footnote" tone="muted" align="ui" style={{ marginTop: space.xs2 }}>
              {tr('qna.cover.uploading', { percent: Math.round(progress * 100) })}
            </Text>
          ) : null}
        </View>
      ) : (
        <View>
          <Touchable
            onPress={() => void pick(false)}
            disabled={disabled}
            feedback="scale"
            noAutoHitSlop
            accessibilityLabel={tr('qna.cover.add')}
            accessibilityHint={tr('qna.cover.addHintA11y')}
            style={[styles.empty, { borderColor: c.border, backgroundColor: c.surfaceSunken, borderRadius: t.radius.lg }]}
          >
            <Icon name="gallery" size={26} color={c.textMuted} />
            <Text variant="subhead" weight="600" tone="secondary" align="center" style={{ marginTop: space.xs2 }}>{tr('qna.cover.add')}</Text>
            <Text variant="footnote" tone="muted" align="center">{tr('qna.cover.addHint')}</Text>
          </Touchable>
          {removed && existing ? (
            <Touchable onPress={() => onRemoveExisting?.(false)} feedback="dim" style={{ paddingVertical: space.sm }}>
              <Text variant="footnote" tone="accent" align="ui">{tr('qna.cover.keep')}</Text>
            </Touchable>
          ) : (
            <View style={styles.actions}>
              <Button label={tr('qna.cover.takePhoto')} icon="camera" variant="secondary" size="sm" disabled={disabled} onPress={() => void pick(true)} />
            </View>
          )}
        </View>
      )}

      <CropSheet
        visible={!!cropUri}
        uri={cropUri}
        initialAspect="wide"
        onClose={() => { setCropUri(null); setCropSource(null) }}
        onDone={onCropped}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  label: { marginTop: 26, marginBottom: space.sm },
  frame: { overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth },
  progressTrack: { position: 'absolute', start: 0, end: 0, bottom: 0, height: 4 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.sm2 },
  spacer: { flex: 1 },
  empty: {
    alignItems: 'center', justifyContent: 'center', paddingVertical: space.xl, paddingHorizontal: space.lg,
    borderWidth: 1, borderStyle: 'dashed', aspectRatio: COVER_RATIO,
  },
})
