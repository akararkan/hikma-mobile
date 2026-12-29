/* Device driver: OS share sheet.

   The app imports this module instead of `expo-sharing` directly, so the native
   dependency has exactly one seam: swap it for a fake in a test or a preview
   (jest `moduleNameMapper`, or a Metro alias) without touching a feature. */
export * from 'expo-sharing'
