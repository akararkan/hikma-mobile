/* Device driver: Address book.

   The app imports this module instead of `expo-contacts` directly, so the native
   dependency has exactly one seam: swap it for a fake in a test or a preview
   (jest `moduleNameMapper`, or a Metro alias) without touching a feature. */
export * from 'expo-contacts'
