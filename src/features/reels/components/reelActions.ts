/* =========================================================
   Reel actions that more than one surface offers: the More menu, the quick
   (long-press) menu and the caption panel. One implementation each, so they
   cannot drift — and every one ends in a visible result: a toast that says
   what happened, or a clear reason it could not.
   ========================================================= */
import * as Clipboard from '@/shared/device/clipboard'
import { api, errorText } from '@/shared/api'
import { toast } from '@/shared/ui'
import { setCaptionTranslation } from '@/features/reels/components/captionTranslations'
import { reelErrorText, type ReelStrings } from '@/features/reels/lib/viewerStrings'

/** A 404/405 with no error code = the route does not exist (an older server); a coded one is a real answer. */
const isMissingRoute = (e: any) => (e?.status === 404 || e?.status === 405) && !e?.code

/** The reel's public link: the read-only `GET /reels/{id}/link`, else the post short link (older server). */
async function reelLinkOf(id: string): Promise<string | null> {
  try {
    const r: any = await api.reels.link(id)
    if (r?.url) return String(r.url)
  } catch (e) {
    if (!isMissingRoute(e)) throw e
  }
  const link: any = await api.posts.shareLink(id)
  return link?.shortUrl || link?.canonicalUrl || null
}

/** Copy the reel's short link. Resolves true when something was copied. */
export async function copyReelLink(id: string, S: ReelStrings): Promise<boolean> {
  try {
    const url = await reelLinkOf(id)
    if (!url) { toast.error(S.linkFailed); return false }
    await Clipboard.setStringAsync(String(url))
    toast.ok(S.linkCopied)
    /* The share ledger hears about it; never blocks the confirmation. */
    api.reels.share(id, { target: 'LINK' }).catch(() => {})
    return true
  } catch (e) {
    toast.error(errorText(e))
    return false
  }
}

/** Ask the server to translate the caption into `lang`; the card/panel swap the text in. */
export async function translateCaption(postId: string, lang: string, S: ReelStrings): Promise<boolean> {
  try {
    const r: any = await api.reels.translate(postId, lang)
    if (r?.text) {
      setCaptionTranslation(postId, String(r.text), r.from ?? null)
      return true
    }
    toast.info(S.translateUnavailable)
    return false
  } catch (e: any) {
    /* 501 / 404 = no translation provider configured on the server: say so plainly. */
    toast.info(e?.status === 501 || e?.status === 404
      ? reelErrorText(e, lang, S.translateUnavailable)
      : reelErrorText(e, lang, errorText(e)))
    return false
  }
}

export interface ReelReportResult {
  /** The reel is hidden for the reporter. */
  hidden: boolean
  /** Offer "Block @creator". */
  canBlock: boolean
  creatorId: string | null
}

/**
 * Report a reel: `POST /reels/{id}/report` (files a safety report AND hides the reel for the reporter),
 * else the plain safety report on an older server. Throws on a real failure (the caller shows it).
 */
export async function fileReelReport(postId: string, reason: string): Promise<ReelReportResult> {
  try {
    const r: any = await api.reels.report(postId, { reason })
    return { hidden: r?.hidden !== false, canBlock: !!r?.canBlock, creatorId: r?.creatorId ?? null }
  } catch (e) {
    if (!isMissingRoute(e)) throw e
  }
  /* targetRef is the MESSAGE-only Snowflake channel — a POST id is a UUID and rides in targetId. */
  await api.settings.safety.report({ targetType: 'POST', targetId: postId, targetRef: undefined, reason, details: undefined })
  return { hidden: true, canBlock: false, creatorId: null }
}
