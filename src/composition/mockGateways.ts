/* In-memory mock adapters for every gateway contract — previews and tests.
   Dev-only: reached through ./dev.ts, which metro stubs out of release builds. */
import type { Gateways } from '@/shared/api/registry'
import { createPostsWorld } from '@/features/posts/services/mockWorld'
import { createMockGateways as activityMock } from '@/features/activity/services/mock'
import { createMockGateways as authMock } from '@/features/auth/services/mock'
import { createMockGateways as feedsMock } from '@/features/feeds/services/mock'
import { createMockGateways as mediaMock } from '@/features/media/services/mock'
import { createMockGateways as messagingMock } from '@/features/messaging/services/mock'
import { createMockGateways as moderationMock } from '@/features/moderation/services/mock'
import { createMockGateways as notificationsMock } from '@/features/notifications/services/mock'
import { createMockGateways as postsMock } from '@/features/posts/services/mock'
import { createMockGateways as profilesMock } from '@/features/profiles/services/mock'
import { createMockGateways as qnaMock } from '@/features/qna/services/mock'
import { createMockGateways as reelsMock } from '@/features/reels/services/mock'
import { createMockGateways as researchMock } from '@/features/research/services/mock'
import { createMockGateways as searchMock } from '@/features/search/services/mock'
import { createMockGateways as settingsMock } from '@/features/settings/services/mock'
import { createMockGateways as storiesMock } from '@/features/stories/services/mock'
import { createMockGateways as suggestionsMock } from '@/features/suggestions/services/mock'
import { createMockGateways as textmodMock } from '@/features/textmod/services/mock'
import { createMockGateways as topicsMock } from '@/features/topics/services/mock'

export function createMockGateways(): Partial<Gateways> {
  /* One world for posts, feeds and reels, so a like in the feed shows on the reel. */
  const world = createPostsWorld()
  return {
    ...activityMock(),
    ...authMock(),
    ...feedsMock(world),
    ...mediaMock(),
    ...messagingMock(),
    ...moderationMock(),
    ...notificationsMock(),
    ...postsMock(world),
    ...profilesMock(),
    ...qnaMock(),
    ...reelsMock(world),
    ...researchMock(),
    ...searchMock(),
    ...settingsMock(),
    ...storiesMock(),
    ...suggestionsMock(),
    ...textmodMock(),
    ...topicsMock(),
  }
}
