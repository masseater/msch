import { toPosix } from "@r_masseater/path-kit";
import { Array as Arr, Option, String as Str, pipe } from "effect";
import { normalize } from "pathe";

import { childrenOf } from "#/workspace/index.ts";

import { isAstNode, stringField } from "./oracle-workspaces.ts";
import type { AstNode } from "./oracle-workspaces.ts";

/** @hime5 msch.boundary-witness.non-file-witness-modules */
const NON_FILE_WITNESS_MODULES = new Set([
  "miniflare",
  "cloudflare:test",
  "cloudflare:workers",
  "wrangler",
  "alchemy",
  "playwright",
  "@playwright/test",
  "puppeteer",
  "happy-dom",
  "jsdom",
  "vite",
  "vite-plus",
  "rolldown",
  "tsdown",
  "esbuild",
  "tsrs",
  "node:child_process",
  "child_process",
  "effect/process",
  "effect/http",
  "node:http",
  "node:https",
  "node:net",
  "node:dgram",
  "node:tls",
  "node:worker_threads",
  "node:cluster",
  "undici",
  "ws",
  "@opentelemetry/sdk-node",
  "@effect/platform-node/NodeServices",
  "vite-plus/lint/plugins-dev",
  "textlint",
  "@textlint/kernel",
  "@r_masseater/repo-kit/repository-fixtures",
  "@r_masseater/workers-otel/vitest-otlp",
]);

/** @hime5 msch.boundary-witness.non-file-witness-prefixes */
const NON_FILE_WITNESS_PREFIXES: readonly string[] = [
  "cloudflare:",
  "@cloudflare/",
  "@alchemy.run/",
  "alchemy/",
  "@distilled.cloud/",
  "tsrs/",
  "effect/process/",
  "effect/http/",
  "@opentelemetry/sdk-node/",
  "@r_masseater/workers-otel/vitest-otlp/",
];

/** @hime5 msch.boundary-witness.non-file-witness-identifiers */
const NON_FILE_WITNESS_IDENTIFIERS = new Set([
  "ChildProcess",
  "ChildProcessSpawner",
  "spawn",
  "spawnSync",
  "execFile",
  "execFileSync",
  "execSync",
  "fetch",
  "WebSocket",
  "createServer",
  "Miniflare",
  "SELF",
  "dlopen",
]);

/** @hime5 msch.boundary-witness.file-read-modules */
const FILE_READ_MODULES = new Set(["node:fs", "node:fs/promises", "fs", "fs/promises"]);

/** @hime5 msch.boundary-witness.file-read-callees */
const FILE_READ_CALLEES = new Set([
  "readFile",
  "readFileSync",
  "readFileString",
  "readdir",
  "readdirSync",
  "walkDirectory",
  "readDirectory",
  "createReadStream",
]);

/** @hime5 msch.boundary-witness.path-callees */
const PATH_CALLEES = new Set(["join", "resolve", "URL"]);

/** @hime5 msch.boundary-witness.analysis */
export interface BoundaryAnalysis {
  readonly hasNonFileWitness: boolean;
  readonly hasFileRead: boolean;
  readonly candidatePaths: readonly string[];
}

/** @hime5 msch.boundary-witness.empty-analysis */
const EMPTY_ANALYSIS: BoundaryAnalysis = {
  hasNonFileWitness: false,
  hasFileRead: false,
  candidatePaths: [],
};

const memberPropertyName = (callee: AstNode): Option.Option<string> => {
  if (callee["computed"] === true) {
    return Option.none();
  }
  const { property } = callee;
  if (isAstNode(property) && property["type"] === "Identifier") {
    return stringField(property, "name");
  }
  return Option.none();
};

const calleeNameOf = (callee: unknown): Option.Option<string> => {
  if (!isAstNode(callee)) {
    return Option.none();
  }
  const kind = stringField(callee, "type");
  if (Option.isNone(kind)) {
    return Option.none();
  }
  if (kind.value === "Identifier") {
    return stringField(callee, "name");
  }
  if (kind.value === "MemberExpression") {
    return memberPropertyName(callee);
  }
  return Option.none();
};

const literalStringsIn = (node: unknown): readonly string[] => {
  if (Arr.isArray(node)) {
    return pipe(node, Arr.flatMap(literalStringsIn));
  }
  if (!isAstNode(node)) {
    return [];
  }
  if (node["type"] === "Literal") {
    return Option.toArray(stringField(node, "value"));
  }
  return pipe(childrenOf(node), Arr.flatMap(literalStringsIn));
};

const pathFromArgs = (args: readonly unknown[]): Option.Option<string> => {
  const parts = pipe(
    args,
    Arr.flatMap(literalStringsIn),
    Arr.filter((part) => Str.isNonEmpty(part) && !Str.startsWith("utf")(part)),
  );
  if (!Arr.isReadonlyArrayNonEmpty(parts)) {
    return Option.none();
  }
  const joined = Arr.join(parts, "/");
  return Option.some(toPosix(normalize(joined)));
};

const isNonFileWitnessModule = (specifier: string): boolean =>
  NON_FILE_WITNESS_MODULES.has(specifier) ||
  pipe(
    NON_FILE_WITNESS_PREFIXES,
    Arr.some((prefix) => Str.startsWith(prefix)(specifier)),
  );

const importAnalysisOf = (node: AstNode): BoundaryAnalysis => {
  const { source } = node;
  if (!isAstNode(source) || source["type"] !== "Literal") {
    return EMPTY_ANALYSIS;
  }
  const specifier = stringField(source, "value");
  if (Option.isNone(specifier)) {
    return EMPTY_ANALYSIS;
  }
  return {
    hasNonFileWitness: isNonFileWitnessModule(specifier.value),
    hasFileRead: FILE_READ_MODULES.has(specifier.value),
    candidatePaths: [],
  };
};

const callPathsOf = (isRelevant: boolean, args: readonly unknown[]): readonly string[] => {
  if (!isRelevant) {
    return [];
  }
  return Option.toArray(pathFromArgs(args));
};

const callAnalysisOf = (node: AstNode): BoundaryAnalysis => {
  const name = calleeNameOf(node["callee"]);
  const { arguments: args } = node;
  if (Option.isNone(name) || !Arr.isArray(args)) {
    return EMPTY_ANALYSIS;
  }
  const isFileRead = FILE_READ_CALLEES.has(name.value);
  const isPathCall = PATH_CALLEES.has(name.value);
  return {
    hasNonFileWitness: NON_FILE_WITNESS_IDENTIFIERS.has(name.value),
    hasFileRead: isFileRead,
    candidatePaths: callPathsOf(isFileRead || isPathCall, args),
  };
};

const identifierAnalysisOf = (node: AstNode): BoundaryAnalysis => {
  const name = stringField(node, "name");
  return {
    hasNonFileWitness: Option.isSome(name) && NON_FILE_WITNESS_IDENTIFIERS.has(name.value),
    hasFileRead: false,
    candidatePaths: [],
  };
};

const nodeAnalysisOf = (node: AstNode): BoundaryAnalysis => {
  const kind = stringField(node, "type");
  if (Option.isNone(kind)) {
    return EMPTY_ANALYSIS;
  }
  if (kind.value === "ImportDeclaration" || kind.value === "ImportExpression") {
    return importAnalysisOf(node);
  }
  if (kind.value === "Identifier") {
    return identifierAnalysisOf(node);
  }
  if (kind.value === "CallExpression" || kind.value === "NewExpression") {
    return callAnalysisOf(node);
  }
  return EMPTY_ANALYSIS;
};

const mergeAnalyses = (items: readonly BoundaryAnalysis[]): BoundaryAnalysis => ({
  hasNonFileWitness: pipe(
    items,
    Arr.some((item) => item.hasNonFileWitness),
  ),
  hasFileRead: pipe(
    items,
    Arr.some((item) => item.hasFileRead),
  ),
  candidatePaths: pipe(
    items,
    Arr.flatMap((item) => item.candidatePaths),
    Arr.dedupe,
  ),
});

export const analyzeBoundaryAst = (node: unknown): BoundaryAnalysis => {
  if (Arr.isArray(node)) {
    return mergeAnalyses(pipe(node, Arr.map(analyzeBoundaryAst)));
  }
  if (!isAstNode(node)) {
    return EMPTY_ANALYSIS;
  }
  const own = nodeAnalysisOf(node);
  const children = pipe(childrenOf(node), Arr.map(analyzeBoundaryAst));
  return mergeAnalyses([own, ...children]);
};
