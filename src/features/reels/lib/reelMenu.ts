/* =========================================================
   The Reels "⋯" menu: which actions appear, and in what order.

   The sheet maps every MenuId to a handler through a Record<MenuId, …>, so a
   new id with no handler is a COMPILE error — there are no dead buttons by
   construction. The unit test pins the plan for a viewer, a signed-out
   viewer, a creator and a held reel.

   Groups (kept together, in this order): share · save · watch · text · get ·
   about · feed · safety · creator · danger.

   Pure (no '@/' imports): node --test imports it directly.
   ========================================================= */

export type MenuId =
  | 'copyLink' | 'sendMessage' | 'share' | 'addToStory' | 'qr'
  | 'saveToCollection'
  | 'captions' | 'speed' | 'quality' | 'pip' | 'pipAuto' | 'autoScroll'
  | 'translate' | 'showOriginal'
  | 'download' | 'remix'
  | 'why' | 'details'
  | 'unfollow' | 'notInterested' | 'showFewer' | 'hideCreator' | 'muteCreator'
  | 'block' | 'report'
  | 'insights' | 'editCaption' | 'whoCanComment' | 'allowDownloads' | 'allowRemix' | 'hideLikes'
  | 'pin' | 'unpin' | 'archive' | 'delete'

export type MenuGroup =
  | 'share' | 'save' | 'watch' | 'text' | 'get' | 'about' | 'feed' | 'safety' | 'creator' | 'danger'

export interface MenuFacts {
  isMine: boolean
  signedIn: boolean
  /** The reel has a caption to translate. */
  hasBody: boolean
  /** A translation is already showing (so "Show original" replaces "Translate"). */
  translationShowing: boolean
  isFollowing: boolean
  /** The pager can tell the engine (it is withheld from signed-out viewers). */
  hasFeedback: boolean
  canDownload: boolean
  canRemix: boolean
  pipSupported: boolean
  /** The reel is held / removed: engagement and sharing are switched off. */
  held: boolean
  /** May this viewer edit and delete it? The server's `canEdit` / lib/postActions.isOwner; absent = `isMine`
   *  (an admin takedown is never editable or deletable by its author). */
  canEdit?: boolean
}

export interface MenuEntry { id: MenuId; group: MenuGroup; destructive?: boolean }

/** The whole menu for these facts, in display order. */
export function reelMenuPlan(f: MenuFacts): MenuEntry[] {
  const out: MenuEntry[] = []
  const add = (id: MenuId, group: MenuGroup, destructive = false) => out.push(destructive ? { id, group, destructive } : { id, group })
  /* Post actions (BRIEF 4.1): Edit FIRST, the normal items, Delete LAST. Guests and other people never get either. */
  const mayEdit = f.isMine && f.signedIn && f.canEdit !== false
  if (mayEdit) add('editCaption', 'creator')

  /* share */
  add('copyLink', 'share')
  if (!f.held) {
    add('share', 'share')
    if (f.signedIn) add('sendMessage', 'share')
    if (f.signedIn) add('addToStory', 'share')
    add('qr', 'share')
  }
  /* save */
  if (f.signedIn && !f.held) add('saveToCollection', 'save')
  if (f.isMine && !f.held) add('insights', 'creator')

  /* watch */
  add('captions', 'watch')
  add('speed', 'watch')
  add('quality', 'watch')
  add('pip', 'watch')
  if (f.pipSupported) add('pipAuto', 'watch')
  add('autoScroll', 'watch')

  /* text */
  if (f.hasBody) add(f.translationShowing ? 'showOriginal' : 'translate', 'text')

  /* get */
  if (f.canDownload) add('download', 'get')
  if (!f.isMine && f.canRemix) add('remix', 'get')

  /* about */
  if (!f.isMine) add('why', 'about')
  add('details', 'about')

  /* feed + safety (someone else's reel) */
  if (!f.isMine) {
    if (f.signedIn && f.isFollowing) add('unfollow', 'feed')
    if (f.hasFeedback) {
      add('notInterested', 'feed')
      add('showFewer', 'feed')
      add('hideCreator', 'feed')
      add('muteCreator', 'feed')
      add('block', 'safety', true)
    }
    add('report', 'safety', true)
  }

  /* creator */
  if (f.isMine) {
    add('whoCanComment', 'creator')
    add('allowDownloads', 'creator')
    add('allowRemix', 'creator')
    add('hideLikes', 'creator')
    add('pin', 'creator')
    add('unpin', 'creator')
    /* 'archive' is held back (2026-12-26): the server still shows an archived reel on the profile and the app has no
       archive list to bring one back from, so the menu would promise "only you can see it" and strand the reel. The
       handler stays; add the entry back with the archive screen. */
    if (mayEdit) add('delete', 'danger', true)
  }
  return out
}

/** A creator PATCH that changes what the card shows has to be read back. */
export const CREATOR_IDS: readonly MenuId[] = [
  'insights', 'editCaption', 'whoCanComment', 'allowDownloads', 'allowRemix', 'hideLikes', 'pin', 'unpin', 'archive', 'delete',
]

/** Ids that open another sheet / screen instead of acting directly. */
export const OPENS_SURFACE: readonly MenuId[] = [
  'share', 'qr', 'speed', 'quality', 'details', 'report', 'why', 'insights', 'editCaption', 'whoCanComment', 'block', 'archive', 'delete', 'saveToCollection', 'remix',
]
