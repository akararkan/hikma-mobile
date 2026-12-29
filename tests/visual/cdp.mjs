/* =========================================================
   Minimal Chrome DevTools Protocol driver — TEST ONLY.

   The UI-integrity audit (docs/ui-audit/REPORT.md) needed a
   browser driver and no package could be installed, so this
   talks to an installed Chrome directly over the DevTools
   Protocol with Node's built-in WebSocket (Node ≥ 22). It is
   never imported by the app and is not part of any bundle.
   ========================================================= */
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const CHROME = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const sleep = ms => new Promise(r => setTimeout(r, ms))

export async function launch({ port = 9303, headless = true, noCors = false } = {}) {
  const profile = mkdtempSync(join(tmpdir(), 'nibras-cdp-'))
  const args = [
    `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--hide-scrollbars',
    '--disable-background-networking', '--disable-extensions', '--mute-audio',
    '--font-render-hinting=none', '--force-color-profile=srgb', '--lang=en-US',
    /* Test browser only: CORS preflights never reach the Fetch interceptor, so
       the runner (which answers unmocked API calls itself) turns CORS off. */
    ...(noCors ? ['--disable-web-security'] : []),
    ...(headless ? ['--headless=new'] : []), 'about:blank',
  ]
  const proc = spawn(CHROME, args, { stdio: 'ignore' })
  let wsUrl = null
  for (let i = 0; i < 100 && !wsUrl; i++) {
    try { wsUrl = (await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()).webSocketDebuggerUrl }
    catch { await sleep(100) }
  }
  if (!wsUrl) { proc.kill('SIGKILL'); throw new Error('Chrome did not expose a DevTools endpoint') }
  const browser = await connect(wsUrl)
  return {
    browser,
    async close() {
      try { await browser.send('Browser.close') } catch { /* already gone */ }
      browser.ws.close(); proc.kill('SIGKILL')
      try { rmSync(profile, { recursive: true, force: true }) } catch { /* best effort */ }
    },
  }
}

function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url)
    let id = 0
    const pending = new Map()
    const listeners = new Set()
    ws.onmessage = ev => {
      const msg = JSON.parse(ev.data)
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id); pending.delete(msg.id)
        msg.error ? rej(new Error(msg.error.message)) : res(msg.result)
      } else if (msg.method) for (const l of listeners) l(msg)
    }
    ws.onerror = reject
    ws.onopen = () => resolve({
      ws,
      send(method, params = {}, sessionId) {
        const msgId = ++id
        ws.send(JSON.stringify({ id: msgId, method, params, ...(sessionId ? { sessionId } : {}) }))
        return new Promise((res, rej) => pending.set(msgId, { res, rej }))
      },
      on(fn) { listeners.add(fn); return () => listeners.delete(fn) },
    })
  })
}

/** One isolated page (its own browser context, so storage never leaks between runs). */
export async function newPage(browser) {
  const { browserContextId } = await browser.send('Target.createBrowserContext', { disposeOnDetach: true })
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank', browserContextId })
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true })
  const send = (m, p) => browser.send(m, p, sessionId)
  const events = []
  const handlers = new Set()
  const off = browser.on(msg => {
    if (msg.sessionId !== sessionId) return
    events.push(msg)
    for (const h of handlers) { try { h(msg) } catch { /* a handler must not kill the run */ } }
  })
  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable'); await send('Log.enable')
  return {
    send, events,
    on(fn) { handlers.add(fn); return () => handlers.delete(fn) },
    async evaluate(expression) {
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text)
      return r.result.value
    },
    async close() { off(); try { await browser.send('Target.closeTarget', { targetId }) } catch { /* gone */ } },
  }
}

export { sleep }
