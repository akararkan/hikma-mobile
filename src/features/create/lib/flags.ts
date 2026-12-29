/* Create-flow feature flags. Read at build time from EXPO_PUBLIC_* (Expo inlines them), so flipping one is a config
   change, not a code change. Cutting a tall / wide picture into slides is the brief's "Phase 3" item (§12 #7); the
   owner asked for it, so it is ON by default and EXPO_PUBLIC_CREATE_SPLIT=0 switches it off. */
export const splitSlidesEnabled = (): boolean => process.env.EXPO_PUBLIC_CREATE_SPLIT !== '0'
