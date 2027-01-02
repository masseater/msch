import { definePreset } from "@r_masseater/vpa-presets";
import { Effect, Record as Rec, pipe } from "effect";

/** @hime5 msch.presets.no-secrets.sinks */
const SINKS = [
  "angular-trusted-html",
  "cleartext-transport",
  "code-injection",
  "command-injection",
  "dangerous-html",
  "deprecated-cipher",
  "dom-document-write",
  "dynamic-module-load",
  "dynamic-regex",
  "electron-unsafe-webpreferences",
  "hardcoded-secret",
  "header-injection",
  "insecure-cookie",
  "insecure-randomness",
  "insecure-temp-file",
  "jquery-html",
  "jwt-alg-none",
  "jwt-verify-missing-algorithms",
  "llm-call-injection",
  "mass-assignment",
  "mysql-multiple-statements",
  "nextjs-open-redirect",
  "nosql-injection",
  "open-redirect",
  "path-traversal",
  "permissive-cors",
  "postmessage-wildcard-origin",
  "prototype-pollution",
  "redos-regex",
  "resource-amplification",
  "route-send-file",
  "secret-pii-log",
  "secret-to-network",
  "sql-injection",
  "ssrf",
  "ssti",
  "template-escape-bypass",
  "tls-validation-disabled",
  "unsafe-buffer-alloc",
  "unsafe-deserialization",
  "weak-crypto",
  "webview-injection",
  "world-writable-permission",
  "xpath-injection",
  "xxe",
  "zip-slip",
] as const;

/** @hime5 msch.presets.no-secrets */
export const noSecrets = definePreset({
  reason: "秘密の値と、外から入れられる危ない値を、コミットに入れない",
  parts: {
    h56m: () =>
      pipe(
        Effect.promise(() => import("./repository-secrets/index.ts")),
        Effect.map(({ SECRETS }) => SECRETS),
        Effect.runPromise,
      ),
    gitHooks: { "pre-commit": ["vp exec msch --staged"] },
    fallow: {
      security: { candidates: [...SINKS, "server-leaks"] },
      rules: {
        "server-leaks": "error",
        ...Rec.fromIterableWith(SINKS, (sink) => [sink, "error"] as const),
      },
    },
  },
});
