/* =========================================================
   Route table — generated from the per-domain handler modules.
   ---------------------------------------------------------
   Order matters: the first pattern that matches wins, so the
   domains are composed in the same order the fixture is merged.
   Regenerate with scratchpad/merge.mjs after adding a domain.
   ========================================================= */
import { routes as users } from '@/mocks/http/handlers/users.js'
import { routes as posts } from '@/mocks/http/handlers/posts.js'
import { routes as moderation } from '@/mocks/http/handlers/moderation.js'
import { routes as reels } from '@/mocks/http/handlers/reels.js'
import { routes as qna } from '@/mocks/http/handlers/qna.js'
import { routes as research } from '@/mocks/http/handlers/research.js'
import { routes as chat } from '@/mocks/http/handlers/chat.js'
import { routes as platform } from '@/mocks/http/handlers/platform.js'
import { routes as extra } from '@/mocks/http/handlers/extra.js'

export const routes = [
  ...users,
  ...posts,
  /* Moderation sits ABOVE reels deliberately. Its own namespace
     (/admin/moderation/**) is unclaimed and could go anywhere, but its fake
     classifier has to screen a story BEFORE the fragment that owns story
     creation writes the row — and the registry has no fall-through, so the
     screening route must be reached first. It hands every clean story straight
     back to reels' handler; see the comment on storyCreateHandler(). */
  ...moderation,
  ...reels,
  ...qna,
  ...research,
  ...chat,
  ...platform,
  ...extra,
]
