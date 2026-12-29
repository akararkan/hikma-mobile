/* =========================================================
   The 17 font faces the app actually uses, required BY FILE PATH.

   WHY NOT `import { Lora_400Regular } from '@expo-google-fonts/lora'`:
   each package's index.js is `export const X = require('./…ttf')` for EVERY
   weight and italic it ships, and Metro registers every asset a required module
   mentions — it cannot tree-shake an asset require. Importing two names from the
   index therefore shipped ALL of them: 53 font files, 11.7 MB, in a bundle that
   loads 17 faces (measured with `expo export`; docs/perf/REPORT.md).

   Requiring the single file ships only that file. The registered family names
   are the keys below, unchanged, so nothing that sets `fontFamily` changes.
   Add a face HERE (and only here) when the design needs one.
   ========================================================= */
 
export const FONT_FILES = {
  Lora_400Regular: require('@expo-google-fonts/lora/400Regular/Lora_400Regular.ttf'),
  Lora_400Regular_Italic: require('@expo-google-fonts/lora/400Regular_Italic/Lora_400Regular_Italic.ttf'),
  Lora_600SemiBold: require('@expo-google-fonts/lora/600SemiBold/Lora_600SemiBold.ttf'),
  Lora_600SemiBold_Italic: require('@expo-google-fonts/lora/600SemiBold_Italic/Lora_600SemiBold_Italic.ttf'),
  Lora_700Bold: require('@expo-google-fonts/lora/700Bold/Lora_700Bold.ttf'),

  IBMPlexSans_400Regular: require('@expo-google-fonts/ibm-plex-sans/400Regular/IBMPlexSans_400Regular.ttf'),
  IBMPlexSans_500Medium: require('@expo-google-fonts/ibm-plex-sans/500Medium/IBMPlexSans_500Medium.ttf'),
  IBMPlexSans_600SemiBold: require('@expo-google-fonts/ibm-plex-sans/600SemiBold/IBMPlexSans_600SemiBold.ttf'),
  IBMPlexSans_700Bold: require('@expo-google-fonts/ibm-plex-sans/700Bold/IBMPlexSans_700Bold.ttf'),

  Vazirmatn_400Regular: require('@expo-google-fonts/vazirmatn/400Regular/Vazirmatn_400Regular.ttf'),
  Vazirmatn_500Medium: require('@expo-google-fonts/vazirmatn/500Medium/Vazirmatn_500Medium.ttf'),
  Vazirmatn_600SemiBold: require('@expo-google-fonts/vazirmatn/600SemiBold/Vazirmatn_600SemiBold.ttf'),
  Vazirmatn_700Bold: require('@expo-google-fonts/vazirmatn/700Bold/Vazirmatn_700Bold.ttf'),

  Amiri_400Regular: require('@expo-google-fonts/amiri/400Regular/Amiri_400Regular.ttf'),
  Amiri_700Bold: require('@expo-google-fonts/amiri/700Bold/Amiri_700Bold.ttf'),

  IBMPlexMono_400Regular: require('@expo-google-fonts/ibm-plex-mono/400Regular/IBMPlexMono_400Regular.ttf'),
  IBMPlexMono_600SemiBold: require('@expo-google-fonts/ibm-plex-mono/600SemiBold/IBMPlexMono_600SemiBold.ttf'),
} as const
