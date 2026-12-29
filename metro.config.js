/* Expo's default transformer ships inlineRequires:false, so the whole startup
   import graph executes eagerly at launch. Inlining defers module execution to
   first use — smaller JS init, and the heavy video route graphs only
   pay their cost on first navigation into them. */
const path = require('path')
const { getDefaultConfig } = require('expo/metro-config')

const config = getDefaultConfig(__dirname)
config.transformer.getTransformOptions = async () => ({
  transform: { experimentalImportSupport: true, inlineRequires: true },
})

/* Keep the demo fixture out of release bundles.

   src/mocks/http/data.json is ~980 KB, and the handlers carry base64 MP4 data URIs
   on top of it. `if (__DEV__)` around the dynamic import in api/http.js does
   NOT strip it: Metro's collectDependencies pass registers every import() it
   sees while walking the AST, which happens BEFORE the constant folding that
   would drop the branch. The dependency edge is recorded either way, so the
   whole mock graph gets compiled into the shipped Hermes bytecode. Measured:
   the gate alone moved the bundle by -0.2%.

   The swap therefore has to happen at resolution time. `context.dev` is false
   for `expo export` and for release builds, true for the dev server — so mock
   mode keeps working everywhere it is actually used. */
const MOCK_INDEX = path.resolve(__dirname, 'src/composition/dev.ts')
const MOCK_STUB = path.resolve(__dirname, 'src/composition/dev.prod.ts')

const upstreamResolve = config.resolver.resolveRequest

/* VISUAL-TEST WEB RENDERER (tests/visual, docs/ui-audit/REPORT.md).
   The app is native-only; the UI-integrity audit renders it through
   react-native-web to measure layout in a real browser. A handful of
   packages have no web build, so — ONLY when NIBRAS_VISUAL_WEB=1 and ONLY for
   the web platform — they resolve to inert stubs in tests/visual/web-stubs.
   Native bundles and normal dev servers never take this branch. */
const VISUAL_WEB = process.env.NIBRAS_VISUAL_WEB === '1'
const WEB_STUBS = path.resolve(__dirname, 'tests/visual/web-stubs')
const webStubFor = (moduleName) => {
  if (!VISUAL_WEB) return null
  const map = require(path.join(WEB_STUBS, 'map.js'))
  for (const [pattern, file] of map) if (pattern.test(moduleName)) return path.join(WEB_STUBS, file)
  return null
}

config.resolver.resolveRequest = (context, moduleName, platform) => {
  const resolve = upstreamResolve ?? context.resolveRequest
  if (platform === 'web') {
    const stub = webStubFor(moduleName)
    if (stub) return { type: 'sourceFile', filePath: stub }
  }
  let resolved
  try {
    resolved = resolve(context, moduleName, platform)
  } catch (e) {
    /* packages/* (signup-core, suggestions-core) are TypeScript written for tsc's NodeNext, which imports "./x.js" for
       "./x.ts". Metro has no such mapping, so a relative ".js" import from inside packages/ that finds no file is retried
       without the extension (the app's own tsconfig `bundler` resolution reads these files the same way). */
    const fromPackage = context.originModulePath && context.originModulePath.includes(`${path.sep}packages${path.sep}`)
    if (fromPackage && /^\.\.?\/.*\.js$/.test(moduleName)) return resolve(context, moduleName.slice(0, -3), platform)
    throw e
  }
  if (
    context.dev === false
    && resolved
    && resolved.type === 'sourceFile'
    && path.resolve(resolved.filePath) === MOCK_INDEX
  ) {
    return { ...resolved, filePath: MOCK_STUB }
  }
  return resolved
}

module.exports = config
