/* =========================================================
   Root layout — the app shell.

   Provider order is load-bearing and not arbitrary:

     GestureHandlerRootView   must be the outermost native view
     KeyboardProvider         needs to wrap anything that scrolls
     SafeAreaProvider         everything below reads insets
     ThemeProvider            colours before anything paints
     QueryProvider            TanStack Query client (server state); the
                              auth + realtime layers invalidate through it
     AuthProvider             owns the session state machine
     RealtimeProvider         needs `signedIn` from AuthProvider
     UpdateHost               the update sheet / force screen (features/update), above every navigator
     StepUpHost + ToastHost   register the two api-layer callbacks
                              (setStepUpPrompt / setToastHandler)

   The last one is why these hosts exist at all: `api/http.js`
   deliberately does not import UI, so the 403 step-up replay
   and the 429 toast reach the user through a registered
   callback instead of an import cycle. Nothing is registered
   until the shell mounts, which is exactly right — a 429 with
   no screen to show it has already missed its moment.
   ========================================================= */
import '@/shared/perf/entryMark'
import '@/composition'
import React from 'react'
import { Platform, StyleSheet, View } from 'react-native'
import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { KeyboardProvider } from 'react-native-keyboard-controller'
import { startNetworkWatch } from '@/shared/platform/network'
import { motion } from '@/shared/theme/tokens'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import * as SplashScreen from 'expo-splash-screen'
import * as SystemUI from 'expo-system-ui'
import { useFonts } from 'expo-font'

import { ThemeProvider, useTheme } from '@/shared/theme/ThemeProvider'
import { FONT_FILES } from '@/shared/theme/fontFiles'
import { useWebFontsReady } from '@/shared/theme/useWebFontsReady'
import '@/shared/i18n'
import { I18nSync } from '@/shared/i18n/I18nSync'
import { QueryProvider } from '@/shared/query/QueryProvider'
import { AuthProvider } from '@/shared/session/AuthContext'
import { RealtimeProvider } from '@/shared/realtime/RealtimeContext'
import { ToastHost, setFontsReady } from '@/shared/ui'
import { hideNativeSplash } from '@/shared/lib/splash'
import { mark } from '@/shared/perf/marks'
import { StepUpHost } from '@/shared/ui/system/StepUpHost'
import { InAppBannerHost } from '@/shared/ui/system/InAppBanner'
import { OfflineBanner } from '@/shared/ui/system/OfflineBanner'
import { UpdateHost } from '@/features/update'

/* Hold the splash only until the fonts settle AND BootGate has painted its
   replica of it. The AUTH wait belongs to BootGate (src/app/index.tsx), which
   owns the slow-boot spinner and the "Continue offline" hatch — holding the
   whole tree here instead kept that hatch unreachable whenever the network was
   the thing that was stuck. The handoff itself is src/shared/lib/splash.ts; nothing
   else in the app calls hideAsync. */
void SplashScreen.preventAutoHideAsync().catch(() => {})

/* THE FONT WAIT IS CAPPED. Seventeen faces have to resolve before the lockup
   can be set in Lora, and waiting for them is right — but `useFonts` has no
   timeout of its own, and a splash whose only exit is a promise is a splash
   that can hang forever. Past this the app comes up on the platform stack and
   the faces swap in behind it, which is a worse first second than the correct
   one and a far better one than none. */
const FONT_WAIT_MS = 2500

export default function RootLayout() {
  /* OXFORD typography (DESIGN.md §4): Lora serif · IBM Plex Sans UI ·
     Amiri Arabic/Kurdish serif · Vazirmatn Arabic UI sans · Plex Mono
     ledger. On load failure the Text primitive silently rides each
     platform's system stack instead. */
  const [fontsLoaded, fontsError] = useFonts(FONT_FILES)
  const webFontsReady = useWebFontsReady(fontsLoaded)
  React.useEffect(() => { setFontsReady(fontsLoaded && !fontsError) }, [fontsLoaded, fontsError])
  React.useEffect(() => { mark('root_mounted') }, [])

  const [fontWaitOver, setFontWaitOver] = React.useState(false)
  React.useEffect(() => {
    const id = setTimeout(() => setFontWaitOver(true), FONT_WAIT_MS)
    return () => clearTimeout(id)
  }, [])

  /* Start watching the connection once, at the root. Everything downstream
     reads the answer synchronously (src/shared/platform/network.js), so the watch has
     to be running before the first upload or feed row asks. */
  React.useEffect(() => startNetworkWatch(), [])

  return (
    <GestureHandlerRootView style={styles.root}>
      <KeyboardProvider>
        <SafeAreaProvider>
          <ThemeProvider>
            <QueryProvider>
              <AuthProvider>
                <RealtimeProvider>
                  <I18nSync />
                  <Shell fontsSettled={fontsLoaded || !!fontsError || fontWaitOver} holdForWebFonts={!webFontsReady && !fontWaitOver} />
                </RealtimeProvider>
              </AuthProvider>
            </QueryProvider>
          </ThemeProvider>
        </SafeAreaProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  )
}

function Shell({ fontsSettled, holdForWebFonts }: { fontsSettled: boolean; holdForWebFonts: boolean }) {
  const t = useTheme()

  /* Keep the OS window background in step with the theme, or a fast scroll
     past the end of a list shows the platform's default white. */
  React.useEffect(() => {
    void SystemUI.setBackgroundColorAsync(t.colors.bg).catch(() => {})
  }, [t.colors.bg])

  React.useEffect(() => {
    if (!fontsSettled) return
    /* Not a bare hideAsync: the OS layer only comes off once BootGate has
       parked its mark on the same geometry, and the choreography under it only
       starts once the dissolve has finished. Both halves of that live in
       src/shared/lib/splash.ts, which also carries the timeout for the routes that
       are not BootGate at all (a notification tap, a deep link). */
    void hideNativeSplash()
  }, [fontsSettled])

  /* No wrong-screen flash despite mounting before `ready`: BootGate redirects
     only once the gate answers, and (app)/_layout re-checks the gate for deep
     links — so the unknown-session frames show BootGate's brand surface, not
     the sign-in screen. */
  return (
    /* UI-M-001: the layout direction lives HERE. Logical props (start/end,
       marginStart, paddingEnd, row order) only mirror when an ancestor declares
       the direction; I18nManager needs an app restart, so the tree declares it
       itself and an ar/ckb choice mirrors immediately. */
    <View style={[styles.root, { backgroundColor: t.colors.bg, direction: t.dir }]} {...webDir(t.dir)}>
      <StatusBar style={t.scheme === 'dark' ? 'light' : 'dark'} />

      {/* Web renderer only (`holdForWebFonts` is false on native): no screen until the faces are fetched, so the
          first paint is never re-wrapped by a font swap (UI-M-010 / 011; useWebFontsReady). */}
      {holdForWebFonts ? null : (
        <Stack
          screenOptions={{
            headerShown: false,               // every screen draws its own <Header>
            contentStyle: { backgroundColor: t.colors.bg },
            animation: t.prefs.reducedMotion ? 'none' : t.isRTL ? 'slide_from_left' : 'slide_from_right',
            /* Drawn from the motion scale — reduced motion already collapses
               the sibling `animation` to 'none'. */
            animationDuration: motion.normal,
          }}
        >
          <Stack.Screen name="index" options={{ animation: 'none' }} />
          <Stack.Screen name="(auth)" options={{ animation: t.prefs.reducedMotion ? 'none' : 'fade' }} />
          <Stack.Screen name="(app)" options={{ animation: t.prefs.reducedMotion ? 'none' : 'fade' }} />
          <Stack.Screen name="+not-found" options={{ presentation: 'modal' }} />
        </Stack>
      )}

      {/* Chrome that outranks the navigator: a toast must sit over a modal. */}
      <InAppBannerHost />
      <OfflineBanner />
      <StepUpHost />
      <ToastHost />
      {/* Update prompts (docs/update): the soft sheet and the force screen, above the guest, signed-in, sign-up and onboarding navigators. */}
      <UpdateHost />
    </View>
  )
}

/* react-native-web resolves start/end from a `dir` context, not from the CSS
   direction, so the web build (and the visual tests that render through it)
   needs the attribute as well. Native ignores it — hence web-only. */
const webDir = (dir: 'ltr' | 'rtl'): object => (Platform.OS === 'web' ? { dir } : {})

const styles = StyleSheet.create({ root: { flex: 1 } })
