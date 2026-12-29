/* =========================================================
   Auto-download and blur decisions — pure, unit-tested.

   Inputs: the user's chat settings (GET /chat/settings:
   autodownload per type per network, blurUnknownMedia), the
   current network, and who sent it. Defaults (spec §2.7): photos
   and voice on both networks; video and documents on Wi-Fi only.
   ========================================================= */

export type DownloadType = 'photos' | 'voice' | 'video' | 'document'
export type Network = 'wifi' | 'mobile' | 'none'

export interface AutoDownloadPrefs {
  photos: { wifi: boolean; mobile: boolean }
  voice: { wifi: boolean; mobile: boolean }
  video: { wifi: boolean; mobile: boolean }
  document: { wifi: boolean; mobile: boolean }
}

export const DEFAULT_AUTODOWNLOAD: AutoDownloadPrefs = {
  photos: { wifi: true, mobile: true },
  voice: { wifi: true, mobile: true },
  video: { wifi: true, mobile: false },
  document: { wifi: true, mobile: false },
}

/** Merge a (possibly partial) server value over the defaults. */
export function mergeAutoDownload(v: any): AutoDownloadPrefs {
  const out = {} as AutoDownloadPrefs
  for (const k of Object.keys(DEFAULT_AUTODOWNLOAD) as DownloadType[]) {
    out[k] = {
      wifi: typeof v?.[k]?.wifi === 'boolean' ? v[k].wifi : DEFAULT_AUTODOWNLOAD[k].wifi,
      mobile: typeof v?.[k]?.mobile === 'boolean' ? v[k].mobile : DEFAULT_AUTODOWNLOAD[k].mobile,
    }
  }
  return out
}

export const downloadTypeOf = (kind: string): DownloadType =>
  kind === 'IMAGE' ? 'photos' : kind === 'VOICE' || kind === 'AUDIO' ? 'voice' : kind === 'VIDEO' ? 'video' : 'document'

export interface MediaDecision {
  /** Fetch the bytes without being asked. */
  download: boolean
  /** Paint blurred, with a tap-to-reveal. */
  blur: boolean
  /** Show no link preview (message requests). */
  noPreview: boolean
}

/**
 * @param senderKnown  the viewer follows the sender (or is followed back / is a friend)
 * @param isRequest    the conversation is still a message request
 */
export function decideMedia(opts: {
  kind: string
  network: Network
  prefs?: Partial<AutoDownloadPrefs> | null
  blurUnknown?: boolean
  senderKnown: boolean
  isRequest?: boolean
  isMine?: boolean
}): MediaDecision {
  if (opts.isMine) return { download: true, blur: false, noPreview: false }
  const blur = (opts.blurUnknown ?? true) && (!opts.senderKnown || !!opts.isRequest)
  if (opts.isRequest) return { download: false, blur, noPreview: true }
  const prefs = mergeAutoDownload(opts.prefs)
  const t = downloadTypeOf(opts.kind)
  const allowed = opts.network === 'wifi' ? prefs[t].wifi : opts.network === 'mobile' ? prefs[t].mobile : false
  /* A blurred item is never fetched on its own: revealing is the user's decision. */
  return { download: allowed && !blur, blur, noPreview: false }
}
