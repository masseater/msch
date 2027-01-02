import { CONCRETE_BOUNDARY_GLOBALS, FILE_READ_EXACT_MODULES } from "@r_masseater/msch-vocabulary";
import { Array as Arr, Option, String as Str, pipe } from "effect";

/** @hime5 msch.concrete-boundaries.head-index */
const HEAD_INDEX = 0;

/** @hime5 msch.concrete-boundaries.alone */
const ALONE = 1;

/** @hime5 msch.concrete-boundaries.head */
const HEAD = 1;

/** @hime5 msch.concrete-boundaries.global-this */
const GLOBAL_THIS = "globalThis";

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

export const stripLeadingGlobalThis = (chain: readonly string[]): readonly string[] => {
  if (chain.length > ALONE && Option.contains(Arr.get(chain, HEAD_INDEX), GLOBAL_THIS)) {
    return Arr.drop(chain, HEAD);
  }
  return chain;
};

export const isConcreteBoundaryMemberChain = (chain: readonly string[]): boolean => {
  const normalized = stripLeadingGlobalThis(chain);
  if (
    chain.length !== normalized.length &&
    normalized.length === ALONE &&
    Option.exists(Arr.head(normalized), (name) => Arr.contains(CONCRETE_BOUNDARY_GLOBALS, name))
  ) {
    return true;
  }
  return Arr.contains(CONCRETE_BOUNDARY_MEMBER_CHAINS, pipe(normalized, Arr.join(".")));
};
