/* =========================================================
   Composition root — the one place that knows every driver.

   Features declare contracts; this file picks the implementations
   (dependency inversion). Imported FIRST by app/_layout so the
   gateway table is full before any screen calls `api.*`.
   ========================================================= */
import { registerGateways } from '@/shared/api/registry'
import { installDevDrivers } from './dev'

import { httpGateways as activityHttp } from '@/features/activity/services'
import { httpGateways as authHttp } from '@/features/auth/services'
import { httpGateways as feedsHttp } from '@/features/feeds/services'
import { httpGateways as guestHttp } from '@/features/guest/services'
import { httpGateways as mediaHttp } from '@/features/media/services'
import { httpGateways as messagingHttp } from '@/features/messaging/services'
import { httpGateways as moderationHttp } from '@/features/moderation/services'
import { httpGateways as notificationsHttp } from '@/features/notifications/services'
import { httpGateways as postsHttp } from '@/features/posts/services'
import { httpGateways as profilesHttp } from '@/features/profiles/services'
import { httpGateways as qnaHttp } from '@/features/qna/services'
import { httpGateways as reelsHttp } from '@/features/reels/services'
import { httpGateways as researchHttp } from '@/features/research/services'
import { httpGateways as searchHttp } from '@/features/search/services'
import { httpGateways as settingsHttp } from '@/features/settings/services'
import { httpGateways as storiesHttp } from '@/features/stories/services'
import { httpGateways as suggestionsHttp } from '@/features/suggestions/services'
import { httpGateways as textmodHttp } from '@/features/textmod/services'
import { httpGateways as topicsHttp } from '@/features/topics/services'

registerGateways({
  ...activityHttp,
  ...authHttp,
  ...feedsHttp,
  ...guestHttp,
  ...mediaHttp,
  ...messagingHttp,
  ...moderationHttp,
  ...notificationsHttp,
  ...postsHttp,
  ...profilesHttp,
  ...qnaHttp,
  ...reelsHttp,
  ...researchHttp,
  ...searchHttp,
  ...settingsHttp,
  ...storiesHttp,
  ...suggestionsHttp,
  ...textmodHttp,
  ...topicsHttp,
})

/* Dev builds only (stripped from release by metro): mock transport and mock gateways. */
installDevDrivers()
