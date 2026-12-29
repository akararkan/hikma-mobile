#!/usr/bin/env node
/* =========================================================
   Security scan — the static half of the five non-negotiable
   checks (docs/NET_SECURITY.md, brief §7.7).

   Read-only. No dependencies. It only reads files (and asks git,
   read-only, whether an .env file is tracked). It NEVER prints the
   text it matched: a finding is a rule, a file and a line number,
   so a real secret can not end up in a terminal or a CI log.

     node scripts/security-scan.mjs [root]            report; exit 1 on any NEW error
     node scripts/security-scan.mjs [root] --json     machine-readable findings
     node scripts/security-scan.mjs [root] --counts   counts by rule only
     node scripts/security-scan.mjs [root] --no-baseline   ignore the baseline (raw result)
     node scripts/security-scan.mjs --update-baseline      rewrite the baseline from the current tree

   A line is excused with a comment on that line or the line above:
       // security-scan-ignore: <reason>
   The reason is required. A bare marker excuses nothing.

   KNOWN, OPEN findings live in scripts/security-baseline.json as exact
   counts per rule and file. A new finding fails; a finding that was fixed
   also fails until the number is lowered — so the list can only shrink.

   It is a set of regular expressions: a net, not a review. Add a rule after
   every incident.
   ========================================================= */
import { readdirSync, readFileSync, statSync, writeFileSync, existsSync } from 'node:fs'
import { join, extname, relative, resolve, dirname } from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const SKIP_DIRS = new Set([
  'node_modules', '.git', 'build', 'dist', 'Pods', '.gradle', '.expo', 'coverage', 'out', '.next',
  '.cxx', 'DerivedData', '.idea', '.vscode', 'xcuserdata',
])
const CODE_EXT = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs'])
const NATIVE_EXT = new Set(['.xml', '.plist', '.gradle', '.kts', '.json'])
const MAX_BYTES = 1_500_000

const SENSITIVE = '(?:access[_-]?token|refresh[_-]?token|id[_-]?token|token|password|passwd|secret|api[_-]?key|apikey|jwt|session|otp|auth)'
/* Constant names that hold a credential's storage key: TOKEN_KEY, REFRESH_KEY, JWT_KEY… */
const SENSITIVE_CONST = '[A-Z0-9_]*(?:TOKEN|REFRESH|JWT|SECRET|PASSWORD|API_?KEY)[A-Z0-9_]*'
/* Plain (not Keychain/Keystore) stores. `(?<![\\w])` keeps `secureStorage.` out. */
const PLAIN_STORE = '(?<![\\w])(?:AsyncStorage|MMKV|mmkv|storage|keyValueStore|localStorage|sessionStorage)'

/** Android: every <intent-filter> that handles VIEW for https must be auto-verified. Returns 1-based line numbers. */
function httpsFilterWithoutAutoVerify(text) {
  const hits = []
  const re = /<intent-filter\b([^>]*)>([\s\S]*?)<\/intent-filter>/g
  let m
  while ((m = re.exec(text)) !== null) {
    const [, attrs, body] = m
    const viewsHttps = /android\.intent\.action\.VIEW/.test(body) && /android:scheme\s*=\s*["']https["']/.test(body)
    if (viewsHttps && !/android:autoVerify\s*=\s*["']true["']/.test(attrs)) hits.push(text.slice(0, m.index).split('\n').length)
  }
  return hits
}

/** @type {Array<{id:string, check:string, severity:'error'|'warn', ext:'code'|'native'|'any', re?:RegExp, fn?:(t:string)=>number[], multiline?:boolean, skipTests?:boolean, exclude?:RegExp, not?:RegExp, message:string}>} */
export const RULES = [
  { id: 'TLS-1', check: 'tls', severity: 'error', ext: 'code', skipTests: true,
    re: /['"`]http:\/\/(?!localhost\b|127\.0\.0\.1\b|10\.0\.2\.2\b|\[::1\]|\$\{|www\.w3\.org\b|schemas\.android\.com\b|ns\.adobe\.com\b)[\w.-]+/i,
    message: 'Plain http:// URL in source. Backend traffic must be https only.' },
  { id: 'TLS-2', check: 'tls', severity: 'error', ext: 'native',
    /* Android DEBUG source sets may allow cleartext to reach a dev machine; they are never in a release build. */
    exclude: /(?:^|[\\/])src[\\/]debug\w*[\\/]/,
    re: /usesCleartextTraffic\s*=\s*["']true["']|cleartextTrafficPermitted\s*=\s*["']true["']|["']usesCleartextTraffic["']\s*:\s*true/i,
    message: 'Android allows cleartext traffic.' },
  { id: 'TLS-3', check: 'tls', severity: 'error', ext: 'native', multiline: true,
    re: /<key>NSAllowsArbitraryLoads<\/key>\s*<true\s*\/>|["']NSAllowsArbitraryLoads["']\s*:\s*true/i,
    message: 'iOS App Transport Security is disabled globally.' },
  { id: 'TLS-5', check: 'tls', severity: 'warn', ext: 'native', multiline: true,
    re: /<key>NSAllowsArbitraryLoads(?:ForMedia|InWebContent)<\/key>\s*<true\s*\/>|["']NSAllowsArbitraryLoads(?:ForMedia|InWebContent)["']\s*:\s*true/i,
    message: 'iOS App Transport Security has a broad exception (media or web content may load without TLS). Write down why, or remove it.' },
  { id: 'TLS-4', check: 'tls', severity: 'error', ext: 'code', skipTests: true,
    re: /rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"]?0/i,
    message: 'TLS verification is switched off.' },
  { id: 'URL-1', check: 'credential-in-url', severity: 'error', ext: 'code', skipTests: true,
    re: new RegExp(`[?&]${SENSITIVE}=\\$\\{|[?&]${SENSITIVE}=['"]\\s*\\+|[?&]${SENSITIVE}=\\$[a-z]`, 'i'),
    message: 'A credential is put into a URL query string. Send it in a header or a body.' },
  { id: 'URL-2', check: 'credential-in-url', severity: 'error', ext: 'code', skipTests: true,
    /* A router href ({ pathname, params }) fills PATH segments, not a query string. */
    not: /\bpathname\s*:/,
    re: new RegExp(`searchParams\\.(?:set|append)\\(\\s*['"]${SENSITIVE}['"]|params\\s*:\\s*\\{[^}]*\\b${SENSITIVE}\\b\\s*:`, 'i'),
    message: 'A credential is added as a URL parameter.' },
  { id: 'STORE-1', check: 'device-storage', severity: 'error', ext: 'code', skipTests: true,
    re: new RegExp(
      `${PLAIN_STORE}\\w*\\.(?:setItem|set)\\(\\s*['"\`][\\w.:-]*${SENSITIVE}[\\w.:-]*['"\`]`
      + `|${PLAIN_STORE}\\.(?:setItem|set)\\(\\s*${SENSITIVE_CONST}\\s*,`, 'i'),
    message: 'A token-like key is written to plain storage. Use Keychain/Keystore (SecureStore).' },
  { id: 'LOG-1', check: 'logging', severity: 'error', ext: 'code', skipTests: true,
    re: new RegExp(`console\\.(?:log|info|warn|error|debug)\\([^)]*\\b${SENSITIVE}\\b`, 'i'),
    message: 'A secret-like value may be logged.' },
  { id: 'ANALYTICS-1', check: 'analytics', severity: 'error', ext: 'code', skipTests: true,
    re: new RegExp(`(?:analytics|track|logEvent|captureEvent|trackEvent)\\w*\\([^)]*\\b${SENSITIVE}\\b`, 'i'),
    message: 'A secret-like name appears in an analytics call.' },
  { id: 'ANALYTICS-2', check: 'analytics', severity: 'warn', ext: 'code', skipTests: true,
    re: /sendDefaultPii\s*:\s*true/,
    message: 'Crash reporting sends default PII. Keep it off.' },
  { id: 'AUTH-1', check: 'auth-header', severity: 'warn', ext: 'code', skipTests: true,
    /* The HTTP core and the stream helper are the two places allowed to build the header. */
    exclude: /(?:^|[\\/])shared[\\/](?:api[\\/]http\.js|net[\\/])/,
    re: /Authorization['"]?\s*[:=]\s*[`'"]Bearer\b/,
    message: 'An Authorization header is built outside the HTTP core. The host must be checked (authHeaderFor) before it is attached.' },
  { id: 'LINK-1', check: 'deep-link', severity: 'warn', ext: 'code', skipTests: true,
    re: /Linking\.(?:openURL|getInitialURL|addEventListener)\b/,
    message: 'Raw Linking use. Incoming URLs go through the resolver; outgoing ones need a scheme check.' },
  { id: 'LINK-2', check: 'deep-link', severity: 'error', ext: 'native', fn: httpsFilterWithoutAutoVerify,
    message: 'An https intent filter has no android:autoVerify="true". Verify the domain and publish assetlinks.json.' },
  { id: 'KEY-1', check: 'secrets', severity: 'error', ext: 'any',
    re: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\bAKIA[0-9A-Z]{16}\b|\bAIza[0-9A-Za-z_-]{35}\b|\bsk_live_[0-9A-Za-z]{16,}\b|\bgh[pousr]_[0-9A-Za-z]{30,}\b/,
    message: 'A secret key is committed.' },
  { id: 'KEY-2', check: 'secrets', severity: 'error', ext: 'code', skipTests: true,
    re: /\beyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}/,
    message: 'A JWT is committed in source.' },
  { id: 'UPLOAD-1', check: 'uploads', severity: 'warn', ext: 'code', skipTests: true,
    re: /ACL\s*:\s*['"]public-read['"]|acl\s*:\s*['"]public-read['"]|makePublic\(/,
    message: 'Public object ACL. Uploads must stay private until approval.' },
]

/* The reason is required: at least one word character after the colon. */
const IGNORE = /security-scan-ignore:\s*\S+/
/* Tests, fixtures and build tooling skip the CODE rules (a script may print the word "token"); the
   SECRET rules (KEY-1, ENV-1) still apply to every file. */
const isTestFile = (p) => /(?:^|[\\/])(?:__tests__|__mocks__|fixtures?|e2e|mocks?|tests?|scripts|tools)[\\/]|\.(?:test|spec)\.[cm]?[jt]sx?$|(?:^|[\\/])[\w.-]+\.config\.[cm]?[jt]s$/.test(p)
/* Files that describe the rules themselves would match every rule. */
const isScannerFile = (p) => /(?:^|[\\/])scripts[\\/]security-scan\.mjs$/.test(p)

function* walk(dir) {
  let names
  try { names = readdirSync(dir) } catch { return }
  for (const name of names) {
    if (SKIP_DIRS.has(name)) continue
    const p = join(dir, name)
    let st
    try { st = statSync(p) } catch { continue }
    if (st.isDirectory()) yield* walk(p)
    else if (st.isFile() && st.size <= MAX_BYTES) yield p
  }
}

const finding = (rule, file, line) => ({ rule: rule.id, check: rule.check, severity: rule.severity, file, line, message: rule.message })

export function scanText(path, text) {
  const ext = extname(path).toLowerCase()
  const kind = CODE_EXT.has(ext) ? 'code' : NATIVE_EXT.has(ext) || path.endsWith('AndroidManifest.xml') ? 'native' : null
  const out = []
  if (isScannerFile(path)) return out
  const lines = text.split(/\r?\n/)
  const test = isTestFile(path)
  const excused = (ln) => IGNORE.test(lines[ln - 1] ?? '') || (ln > 1 && IGNORE.test(lines[ln - 2] ?? ''))
  for (const rule of RULES) {
    if (rule.ext !== 'any' && rule.ext !== kind) continue
    if (rule.skipTests && test) continue
    if (rule.exclude && rule.exclude.test(path)) continue
    if (rule.fn) {
      for (const ln of rule.fn(text)) if (!excused(ln)) out.push(finding(rule, path, ln))
      continue
    }
    if (rule.multiline) {
      const re = new RegExp(rule.re.source, rule.re.flags.includes('g') ? rule.re.flags : rule.re.flags + 'g')
      let m
      while ((m = re.exec(text)) !== null) {
        const ln = text.slice(0, m.index).split('\n').length
        if (!excused(ln)) out.push(finding(rule, path, ln))
        if (m[0] === '') re.lastIndex += 1
      }
      continue
    }
    lines.forEach((line, i) => {
      if (rule.re.test(line) && !(rule.not && rule.not.test(line)) && !excused(i + 1)) out.push(finding(rule, path, i + 1))
    })
  }
  return out
}

const isEnvFile = (p) => /(^|[\\/])\.env(\.|$)/.test(p)
const isEnvTemplate = (p) => /\.(example|sample|template)$/.test(p)

/** true = tracked by git; false = not tracked; null = not a git work tree (unknown). */
function gitTracks(root, rel) {
  try {
    execFileSync('git', ['-C', root, 'ls-files', '--error-unmatch', '--', rel], { stdio: 'ignore' })
    return true
  } catch (e) {
    return e && typeof e.status === 'number' && e.status === 1 ? false : null
  }
}

export function scanDir(root, opts = {}) {
  const tracks = opts.gitTracks ?? gitTracks
  /* Paths (relative, forward slashes) that are not part of the product: a vendored porting kit, say. */
  const skip = (opts.exclude ?? []).map((x) => String(x).replace(/\/+$/, ''))
  const findings = []
  for (const file of walk(root)) {
    const ext = extname(file).toLowerCase()
    const rel = relative(root, file)
    const relPosix = rel.split('\\').join('/')
    if (skip.some((x) => relPosix === x || relPosix.startsWith(x + '/'))) continue
    if (isEnvFile(file) && !isEnvTemplate(file)) {
      /* A developer's own ignored .env is normal. One that git tracks (or a tree that is not a
         repository at all, where we can not tell) is the finding. */
      if (tracks(root, rel) !== false) {
        findings.push({ rule: 'ENV-1', check: 'secrets', severity: 'error', file: rel, line: 1, message: 'An .env file is committed (or this is not a git tree). Commit only .env.example with empty values.' })
      }
    }
    if (!CODE_EXT.has(ext) && !NATIVE_EXT.has(ext) && !file.endsWith('AndroidManifest.xml') && !isEnvFile(file)) continue
    let text
    try { text = readFileSync(file, 'utf8') } catch { continue }
    findings.push(...scanText(rel, text))
  }
  return findings
}

/* ---------- baseline (known, open findings) ---------- */

/** findings → { "RULE file": count } for error-severity findings only. */
export function countsOf(findings) {
  const out = {}
  for (const f of findings) {
    if (f.severity !== 'error') continue
    const k = `${f.rule} ${f.file}`
    out[k] = (out[k] ?? 0) + 1
  }
  return out
}

/** → { fresh: finding[], stale: string[] } against a baseline of exact counts.
 *  `exists(file)` lets the caller skip baseline entries for files that are not on disk at all — the native
 *  folders (android/, ios/) are generated and git-ignored, so a CI run without a prebuild must not read
 *  "file absent" as "finding fixed". */
export function compareToBaseline(findings, baseline, exists = () => true) {
  const now = countsOf(findings)
  const fresh = []
  const seen = {}
  for (const f of findings) {
    if (f.severity !== 'error') continue
    const k = `${f.rule} ${f.file}`
    seen[k] = (seen[k] ?? 0) + 1
    if (seen[k] > (baseline[k] ?? 0)) fresh.push(f)
  }
  const stale = Object.keys(baseline).filter(k => (now[k] ?? 0) < baseline[k] && exists(k.slice(k.indexOf(' ') + 1)))
    .map(k => `${k}: baseline ${baseline[k]}, found ${now[k] ?? 0}`)
  return { fresh, stale }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const args = process.argv.slice(2)
  const flag = (n) => args.includes(n)
  const here = dirname(fileURLToPath(import.meta.url))
  const root = resolve(args.find((a) => !a.startsWith('--')) ?? join(here, '..'))
  const baselinePath = join(root, 'scripts/security-baseline.json')
  const saved = existsSync(baselinePath) ? JSON.parse(readFileSync(baselinePath, 'utf8')) : {}
  const exclude = Object.keys(saved.exclude ?? {})
  const findings = scanDir(root, { exclude })
  const errors = findings.filter((f) => f.severity === 'error')
  const warns = findings.filter((f) => f.severity === 'warn')

  if (flag('--update-baseline')) {
    writeFileSync(baselinePath, JSON.stringify({
      note: 'Known, open security-scan errors: exact counts per rule and file. Lower a number when a finding is fixed; never raise one without the owner. "exclude" lists paths that are not part of the product, each with its reason.',
      exclude: saved.exclude ?? {},
      errors: countsOf(findings),
    }, null, 2) + '\n')
    console.log(`security-scan: baseline written (${errors.length} error(s) in ${Object.keys(countsOf(findings)).length} rule/file pair(s))`)
    process.exit(0)
  }

  if (flag('--json')) {
    console.log(JSON.stringify(findings, null, 2))
    process.exit(errors.length ? 1 : 0)
  }

  if (flag('--counts')) {
    const byRule = {}
    for (const f of findings) byRule[f.rule] = (byRule[f.rule] ?? 0) + 1
    for (const r of RULES.map((x) => x.id).concat('ENV-1')) if (byRule[r]) console.log(`${r.padEnd(12)} ${String(byRule[r]).padStart(4)}`)
    console.log(`\n${errors.length} error(s), ${warns.length} warning(s)`)
    process.exit(0)
  }

  const baseline = flag('--no-baseline') ? {} : (saved.errors ?? {})
  const { fresh, stale } = compareToBaseline(findings, baseline, (file) => existsSync(join(root, file)))
  const known = errors.length - fresh.length

  for (const f of warns) console.log(`WARN  ${f.rule} ${f.file}:${f.line}  ${f.message}`)
  for (const f of errors) console.log(`${fresh.includes(f) ? 'ERROR' : 'KNOWN'} ${f.rule} ${f.file}:${f.line}  ${f.message}`)
  for (const s of stale) console.log(`STALE ${s}  — the finding was fixed: lower the number in scripts/security-baseline.json`)
  console.log(`\nsecurity-scan: ${fresh.length} new error(s), ${known} known open error(s), ${warns.length} warning(s)${stale.length ? `, ${stale.length} stale baseline entr${stale.length === 1 ? 'y' : 'ies'}` : ''}`)
  process.exit(fresh.length || stale.length ? 1 : 0)
}
