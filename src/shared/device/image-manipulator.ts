/* Device driver: Image resize / compress.

   The app imports this module instead of `expo-image-manipulator` directly, so the native
   dependency has exactly one seam: swap it for a fake in a test or a preview
   (jest `moduleNameMapper`, or a Metro alias) without touching a feature. */
export * from 'expo-image-manipulator'
