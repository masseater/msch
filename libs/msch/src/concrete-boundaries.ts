import { Array as Arr, Option, String as Str, pipe } from "effect";

/** @hime5 msch.concrete-boundaries.zero */
const ZERO = 0;

/** @hime5 msch.concrete-boundaries.one */
const ONE = 1;

/** @hime5 msch.concrete-boundaries.global-this */
const GLOBAL_THIS = "globalThis";

/** @hime5 msch.concrete-boundaries.file-read-exact-modules */
export const FILE_READ_EXACT_MODULES: readonly string[] = [
  "node:fs",
  "node:fs/promises",
  "fs",
  "fs/promises",
];

/** @hime5 msch.concrete-boundaries.non-file-exact-modules */
const NON_FILE_BOUNDARY_EXACT_MODULES: readonly string[] = [
  "cloudflare:test",
  "cloudflare:workers",
  "miniflare",
  "wrangler",
  "workerd",
  "alchemy",
  "node:http",
  "node:https",
  "node:http2",
  "node:net",
  "node:tls",
  "node:dgram",
  "http",
  "https",
  "net",
  "hono",
  "undici",
  "ws",
  "@opentelemetry/sdk-node",
  "@r_masseater/workers-otel/vitest-otlp",
  "playwright",
  "@playwright/test",
  "puppeteer",
  "happy-dom",
  "jsdom",
  "vite",
  "vite-plus",
  "vite-plus/lint/plugins-dev",
  "textlint",
  "@textlint/kernel",
  "rolldown",
  "rollup",
  "esbuild",
  "tsdown",
  "webpack",
  "oxc-transform",
  "oxc-parser",
  "tsrs",
  "node:child_process",
  "child_process",
  "node:worker_threads",
  "worker_threads",
  "node:cluster",
  "node:dns",
  "node:os",
  "node:sqlite",
  "node:inspector",
  "node:readline",
  "node:repl",
  "node:vm",
  "execa",
  "tinyexec",
  "cross-spawn",
  "better-sqlite3",
  "tree-sitter",
  "@vscode/tree-sitter-wasm",
  "@effect/platform-node",
  "@effect/platform-node-shared",
  "@r_masseater/repo-kit/node-repository-files",
  "@r_masseater/repo-kit/repository-fixtures",
];

/** @hime5 msch.concrete-boundaries.module-prefixes */
const CONCRETE_BOUNDARY_MODULE_PREFIXES: readonly string[] = [
  "cloudflare:",
  "@cloudflare/",
  "@alchemy.run/",
  "alchemy/",
  "@distilled.cloud/",
  "@playwright/",
  "@vitejs/",
  "tsrs/",
  "@opentelemetry/sdk-node/",
  "@effect/platform-node/",
  "@effect/platform-node-shared/",
  "@r_masseater/workers-otel/vitest-otlp/",
  "#attw-upstream/",
  "textlint/",
];

/** @hime5 msch.concrete-boundaries.globals */
export const CONCRETE_BOUNDARY_GLOBALS: readonly string[] = [
  "fetch",
  "WebSocket",
  "Worker",
  "SELF",
  "Miniflare",
];

/** @hime5 msch.concrete-boundaries.member-chains */
const CONCRETE_BOUNDARY_MEMBER_CHAINS: readonly string[] = [
  "SELF.fetch",
  "WebAssembly.instantiate",
  "WebAssembly.compile",
  "Deno.serve",
  "Bun.serve",
  "Command.make",
  "ChildProcess.make",
  "FetchHttpClient.layer",
  "browser.newPage",
  "page.goto",
];

export const isNonFileConcreteBoundaryModule = (specifier: string): boolean =>
  Arr.contains(NON_FILE_BOUNDARY_EXACT_MODULES, specifier) ||
  pipe(
    CONCRETE_BOUNDARY_MODULE_PREFIXES,
    Arr.some((prefix) => Str.startsWith(prefix)(specifier)),
  );

export const isConcreteBoundaryModule = (specifier: string): boolean =>
  Arr.contains(FILE_READ_EXACT_MODULES, specifier) || isNonFileConcreteBoundaryModule(specifier);

const stripLeadingGlobalThis = (chain: readonly string[]): readonly string[] => {
  if (chain.length > ONE && Option.contains(Arr.get(chain, ZERO), GLOBAL_THIS)) {
    return Arr.drop(chain, ONE);
  }
  return chain;
};

export const isConcreteBoundaryMemberChain = (chain: readonly string[]): boolean => {
  const normalized = stripLeadingGlobalThis(chain);
  if (
    chain.length !== normalized.length &&
    normalized.length === ONE &&
    Option.exists(Arr.head(normalized), (name) => Arr.contains(CONCRETE_BOUNDARY_GLOBALS, name))
  ) {
    return true;
  }
  return Arr.contains(CONCRETE_BOUNDARY_MEMBER_CHAINS, pipe(normalized, Arr.join(".")));
};
