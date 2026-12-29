// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require("eslint-config-expo/flat");

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ["dist/*"],
  },
  {
    /* The window is edge-to-edge on Android (app.json), so it never resizes
       for the IME and `adjustResize` cannot save a layout. RN's own
       KeyboardAvoidingView has no Android implementation — with
       behavior={Platform.OS === 'ios' ? 'padding' : undefined} it degrades to
       a plain View and every docked composer sits under the keyboard. The
       controller's KAV measures the real frame on both platforms, so the
       house style is `behavior="padding"` unconditionally with
       keyboardVerticalOffset={0}. This rule exists because that import was
       written the wrong way three separate times. */
    rules: {
      "no-restricted-imports": ["error", {
        paths: [{
          name: "react-native",
          importNames: ["KeyboardAvoidingView"],
          message:
            "Import KeyboardAvoidingView from 'react-native-keyboard-controller' instead — " +
            "RN's is a no-op on Android under edge-to-edge. Use behavior=\"padding\" and keyboardVerticalOffset={0}.",
        }],
      }],
    },
  },
  {
    /* ONE transport (docs/NET_SECURITY.md, networking brief §3.1). Every request goes through
       src/shared/api/http.js: that is where the Authorization header is limited to our own host, the
       refresh is single-flight, every request gets a deadline and an X-Request-Id, and errors are logged
       without their path. A bare fetch / XHR / WebSocket elsewhere has none of that. Event streams go
       through shared/realtime/sse.js with shared/net/guard.ts streamAuth() — never a token in the URL.
       (A local variable that happens to be called `fetch` is not the global and is not flagged.) */
    files: ["src/**/*.{js,jsx,ts,tsx}"],
    ignores: ["src/shared/api/http.js", "src/**/__tests__/**"],
    rules: {
      "no-restricted-globals": ["error",
        { name: "fetch", message: "Use `http` from '@/shared/api/http.js' — the one transport (auth host check, refresh, deadline, request id)." },
        { name: "XMLHttpRequest", message: "Use `http.uploadX` from '@/shared/api/http.js' — the one transport." },
        { name: "WebSocket", message: "Open realtime connections through '@/shared/realtime' so they authenticate with a header, never a URL token." },
      ],
    },
  },
  {
    /* Storage and stream libraries are reached through their one shim each, so "where can a token be
       written" and "where is a stream dialled" each have a single answer. This block has to repeat the
       KeyboardAvoidingView entry above: a later no-restricted-imports replaces an earlier one. */
    files: ["src/**/*.{js,jsx,ts,tsx}"],
    ignores: ["src/shared/storage/storage.js", "src/shared/realtime/sse.js", "src/**/__tests__/**"],
    rules: {
      "no-restricted-imports": ["error", {
        paths: [
          {
            name: "react-native",
            importNames: ["KeyboardAvoidingView"],
            message:
              "Import KeyboardAvoidingView from 'react-native-keyboard-controller' instead — " +
              "RN's is a no-op on Android under edge-to-edge. Use behavior=\"padding\" and keyboardVerticalOffset={0}.",
          },
          { name: "react-native-mmkv", message: "Use `storage` from '@/shared/storage/storage.js'. Credentials go to `secureStorage`, never to plain storage." },
          { name: "react-native-sse", message: "Use `EventSource` from '@/shared/realtime/sse.js' with streamAuth() headers." },
        ],
      }],
    },
  },
]);
