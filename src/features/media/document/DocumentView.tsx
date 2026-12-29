/* =========================================================
   DocumentView — draws one document inside the app.

   iPhone: the system web view renders PDF, Word, Excel, PowerPoint and text
   natively, with pinch-zoom and page scrolling. Web: a frame (PDF, text).
   Elsewhere, or if loading fails: a file card with "Open with…".

   The web view only ever loads the document's own http(s) address, with
   scripts off. A link tapped inside the document opens in the in-app
   browser instead of replacing the document.
   ========================================================= */
import React from 'react'
import { Platform, StyleSheet, View } from 'react-native'
import { WebView, type WebViewNavigation } from 'react-native-webview'
import * as WebBrowser from '@/shared/device/web-browser'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { formatBytes } from '@/shared/lib/format'
import { Button, Icon, Spinner, Text } from '@/shared/ui'
import { docKindOf, docLabel, extensionOf, isWebUrl, rendersInline } from './documentKind'

/* English only for now (owner, 2026-12-26); one table so a catalog can take it over. */
const TEXT = {
  failed: 'This file could not be shown here.',
  openWith: 'Open with…',
}

export interface DocumentViewProps {
  url: string
  name: string
  mime?: string | null
  size?: number | null
  /** "Open with…": hand the file to the system (Save to Files, another app). */
  onOpenOutside: () => void
}

export function DocumentView({ url, name, mime, size, onOpenOutside }: DocumentViewProps) {
  const t = useTheme()
  const c = t.colors
  const [failed, setFailed] = React.useState(false)
  React.useEffect(() => { setFailed(false) }, [url])   // eslint-disable-line react-hooks/set-state-in-effect -- a new address gets a fresh try

  const kind = docKindOf({ url, name, mime })
  const inline = isWebUrl(url) && rendersInline(kind, Platform.OS) && !failed

  const leaveForLinks = React.useCallback((req: WebViewNavigation) => {
    if (req.url === url || (req as any).navigationType !== 'click') return true
    if (isWebUrl(req.url)) void WebBrowser.openBrowserAsync(req.url).catch(() => {})
    return false
  }, [url])

  if (inline && Platform.OS === 'web') {
    return React.createElement('iframe', {
      src: url,
      title: name,
      style: { flex: 1, width: '100%', height: '100%', border: 0, backgroundColor: c.surfaceSunken },
    })
  }

  if (inline) {
    return (
      <WebView
        source={{ uri: url }}
        originWhitelist={['https://*', 'http://*']}
        javaScriptEnabled={false}
        setSupportMultipleWindows={false}
        allowsLinkPreview={false}
        onShouldStartLoadWithRequest={leaveForLinks}
        startInLoadingState
        renderLoading={() => (
          <View style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: c.surfaceSunken }]}>
            <Spinner size="large" />
            <Text variant="footnote" tone="muted" align="center" numberOfLines={1} style={styles.loadingName}>{name}</Text>
          </View>
        )}
        onError={() => setFailed(true)}
        onHttpError={() => setFailed(true)}
        style={[styles.fill, { backgroundColor: c.surfaceSunken }]}
        accessibilityLabel={name}
      />
    )
  }

  const ext = extensionOf(name) || extensionOf(url)
  return (
    <View style={[styles.fill, styles.center, { backgroundColor: c.surfaceSunken }]}>
      <View style={[styles.tile, { backgroundColor: c.dangerSoft }]}>
        {ext ? <Text variant="title3" weight="700" color={c.dangerText}>{ext.toUpperCase().slice(0, 4)}</Text> : <Icon name="file" size={30} color={c.dangerText} />}
      </View>
      <Text variant="headline" align="center" numberOfLines={3} style={styles.name}>{name}</Text>
      <Text variant="footnote" tone="muted" align="center" style={styles.meta}>
        {[docLabel(kind), formatBytes(size ?? null, { zero: '' })].filter(Boolean).join(' · ')}
      </Text>
      {failed ? (
        <Text variant="footnote" tone="muted" align="center" style={styles.note}>{TEXT.failed}</Text>
      ) : null}
      <Button label={TEXT.openWith} icon="external" variant="primary" size="lg" onPress={onOpenOutside} style={styles.open} />
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.xl },
  loadingName: { marginTop: space.md, maxWidth: 280 },
  tile: { width: 84, height: 104, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  name: { marginTop: space.lg, maxWidth: 320 },
  meta: { marginTop: space.xs },
  note: { marginTop: space.sm, maxWidth: 300 },
  open: { marginTop: space.xl, minWidth: 220 },
})
