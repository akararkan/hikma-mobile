/* =========================================================
   Web only: wait for the faces to be FETCHED, not just registered.

   expo-font on web registers an @font-face per face and resolves `useFonts`
   at once; the browser then downloads a face the first time text in it is
   painted, and until it arrives the text is invisible (font-display: auto →
   block period) and laid out with fallback metrics. The first real paint is
   therefore re-wrapped when the face lands — UI-M-010 / 011: CLS 0.1–0.15 on
   the profile in the renderer, and again when the language flips to Sorani /
   Arabic and Vazirmatn is first needed.

   TWO TRAPS this hook exists to get right:
     · every `Font.loadAsync` (the vector-icon sets call it the first time an
       icon renders) appends a rule to the SAME <style> element, which re-parses
       it and resets EVERY FontFace to "unloaded". So the icon fonts are loaded
       FIRST; only then are all the faces fetched, and the set is stable.
     · `document.fonts.load()` finds nothing until the rules exist, so the
       caller passes `useFonts`' own `registered` flag.

   Native has no such step — the OS splash covers the screen until `useFonts`
   has really loaded every face (see _layout) — so this hook is `true` there
   from the first render and costs nothing. On web it never rejects; the
   caller bounds the wait with its own timeout.
   ========================================================= */
import React from 'react'
import { Platform } from 'react-native'
import Ionicons from '@expo/vector-icons/Ionicons'
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons'
import Feather from '@expo/vector-icons/Feather'

type WebFonts = { load: (spec: string) => Promise<unknown>; forEach: (cb: (face: { family: string }) => void) => void }

const webFonts = (): WebFonts | undefined => (globalThis as { document?: { fonts?: WebFonts } }).document?.fonts

export function useWebFontsReady(registered: boolean): boolean {
  /* Nothing to wait for on native, or on a web runtime without the FontFaceSet API. */
  const [ready, setReady] = React.useState(() => Platform.OS !== 'web' || !webFonts()?.load)
  React.useEffect(() => {
    const fonts = webFonts()
    if (Platform.OS !== 'web' || !registered || !fonts) return
    let alive = true
    void (async () => {
      await Promise.all([Ionicons, MaterialCommunityIcons, Feather].map(set => Promise.resolve(set.loadFont()).catch(() => null)))
      const families = new Set<string>()
      fonts.forEach(face => families.add(face.family))
      await Promise.all([...families].map(family => fonts.load(`16px "${family}"`).catch(() => null)))
    })().finally(() => { if (alive) setReady(true) })
    return () => { alive = false }
  }, [registered])
  return ready
}
