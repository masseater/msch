import {
  JSON_EXTENSION,
  PACKAGE_JSON_FILE,
  PNPM_WORKSPACE_FILE,
  TSCONFIG_FILE,
} from "@r_masseater/glossary";
import { CARGO_LOCK_FILE, CARGO_TOML_FILE, PNPM_LOCK_FILE } from "@r_masseater/msch-vocabulary";
import { baseName } from "@r_masseater/quinvaro";
import { Array as Arr, Option, Predicate, Record as Rec, String as Str, pipe } from "effect";
import type { ESTree, Rule } from "vite-plus/lint/plugins";

import type { Problem } from "./autofix.ts";

/** @hime5 msch.ecosystem-readers.format */
type Format = "json" | "toml" | "typescript" | "yaml";

/** @hime5 msch.ecosystem-readers.ecosystem-file */
interface EcosystemFile {
  readonly matches: (name: string) => boolean;
  readonly format: Format;
  readonly officialModules: readonly string[];
  readonly reader: string;
}

/** @hime5 msch.ecosystem-readers.vite-config-extensions */
const VITE_CONFIG_EXTENSIONS: readonly string[] = ["js", "ts", "mjs", "cjs", "mts", "cts"];

const isViteConfigName = (name: string): boolean => {
  if (!Str.startsWith("vite.config.")(name)) {
    return false;
  }
  const extension = Str.slice("vite.config.".length)(name);
  return Arr.contains(VITE_CONFIG_EXTENSIONS, extension);
};

const isTsconfigName = (name: string): boolean =>
  name === TSCONFIG_FILE ||
  (Str.startsWith("tsconfig.")(name) && Str.endsWith(JSON_EXTENSION)(name));

/** @hime5 msch.ecosystem-readers.files */
const ECOSYSTEM_FILES: readonly EcosystemFile[] = [
  {
    matches: (name) => name === PNPM_WORKSPACE_FILE,
    format: "yaml",
    officialModules: [
      "@r_masseater/pnpm-files/pnpm",
      "@pnpm/workspace.workspace-manifest-reader",
      "@pnpm/workspace.workspace-manifest-writer",
      "@pnpm/workspace.projects-reader",
    ],
    reader:
      "readWorkspaceManifest, findWorkspaceProjects or updateWorkspaceManifest from @r_masseater/pnpm-files/pnpm, which run the @pnpm readers",
  },
  {
    matches: (name) => name === PNPM_LOCK_FILE,
    format: "yaml",
    officialModules: ["@r_masseater/pnpm-files/pnpm", "@pnpm/lockfile.fs"],
    reader:
      "readWantedLockfile, lockedPackageIds or lockedGraph from @r_masseater/pnpm-files/pnpm, which run @pnpm/lockfile.fs",
  },
  {
    matches: (name) => name === CARGO_TOML_FILE || name === CARGO_LOCK_FILE,
    format: "toml",
    officialModules: [],
    reader: "cargo metadata",
  },
  {
    matches: isTsconfigName,
    format: "json",
    officialModules: ["tsconfck", "typescript"],
    reader: "parse from tsconfck or the TypeScript compiler API",
  },
  {
    matches: isViteConfigName,
    format: "typescript",
    officialModules: ["vite-plus"],
    reader:
      "resolveConfigFromFile from vite-plus, or parse from vite-plus for a read that must not run the file",
  },
  {
    matches: (name) => name === PACKAGE_JSON_FILE,
    format: "json",
    officialModules: [
      "@r_masseater/pnpm-files/npm",
      "@r_masseater/pnpm-files",
      "@npmcli/package-json",
    ],
    reader:
      "readPackageJson, readVersionedPackageJson or updatePackageJson from @r_masseater/pnpm-files/npm",
  },
];

/** @hime5 msch.ecosystem-readers.parser-modules */
const PARSER_MODULES: Readonly<Record<Format, readonly string[]>> = {
  json: ["jsonc-parser", "json5", "strip-json-comments"],
  toml: ["smol-toml", "@iarna/toml", "toml", "toml-eslint-parser"],
  typescript: ["typescript", "oxc-parser", "@babel/parser", "@typescript-eslint/parser", "acorn"],
  yaml: ["yaml", "js-yaml"],
};

/** @hime5 msch.ecosystem-readers.raw-read-functions */
const RAW_READ_FUNCTIONS: readonly string[] = [
  "readFile",
  "readFileSync",
  "readFileString",
  "readText",
  "readTextFile",
];

/** @hime5 msch.ecosystem-readers.regex-receiver-methods */
const REGEX_RECEIVER_METHODS: readonly string[] = ["test", "exec"];

/** @hime5 msch.ecosystem-readers.regex-argument-methods */
const REGEX_ARGUMENT_METHODS: readonly string[] = [
  "match",
  "matchAll",
  "replace",
  "replaceAll",
  "split",
  "search",
];

/** @hime5 msch.ecosystem-readers.candidate */
interface Candidate {
  readonly node: ESTree.Node;
  readonly name: string;
  readonly entry: EcosystemFile;
}

/** @hime5 msch.ecosystem-readers.regex-call */
interface RegexCall {
  readonly method: string;
  readonly target: ESTree.Node;
}

/** @hime5 msch.ecosystem-readers.file-signals */
interface FileSignals {
  readonly imported: readonly string[];
  readonly jsonParserCalls: readonly string[];
  readonly regexBindings: ReadonlySet<string>;
  readonly regexCalls: readonly RegexCall[];
  readonly hasRawRead: boolean;
}

/** @hime5 msch.ecosystem-readers.call-classification */
type CallClassification =
  | { readonly kind: "none" }
  | { readonly kind: "json-parser"; readonly name: string }
  | { readonly kind: "raw-read" }
  | { readonly kind: "regex"; readonly call: RegexCall };

const isRegexNode = (node: ESTree.Node): boolean => {
  if (node.type === "Literal" && "regex" in node && Predicate.isNotUndefined(node.regex)) {
    return true;
  }
  if (node.type === "NewExpression" || node.type === "CallExpression") {
    return node.callee.type === "Identifier" && node.callee.name === "RegExp";
  }
  return false;
};

const isRegexExpression = (node: ESTree.Node, bindings: ReadonlySet<string>): boolean =>
  isRegexNode(node) || (node.type === "Identifier" && bindings.has(node.name));

const matchCandidate = (node: ESTree.Node, text: string): Option.Option<Candidate> => {
  const name = baseName(text);
  return pipe(
    ECOSYSTEM_FILES,
    Arr.findFirst((entry) => entry.matches(name)),
    Option.map((entry) => ({ node, name, entry })),
  );
};

const classifyRegexMemberCall = (
  method: string,
  callee: ESTree.MemberExpression,
  args: readonly ESTree.Argument[],
): CallClassification => {
  if (Arr.contains(REGEX_RECEIVER_METHODS, method)) {
    return { kind: "regex", call: { method, target: callee.object } };
  }
  if (Arr.contains(REGEX_ARGUMENT_METHODS, method)) {
    const first = Arr.head(args);
    if (Option.isSome(first)) {
      return { kind: "regex", call: { method, target: first.value } };
    }
  }
  return { kind: "none" };
};

const classifyMemberCall = (
  callee: ESTree.MemberExpression,
  args: readonly ESTree.Argument[],
): CallClassification => {
  if (callee.computed || callee.property.type !== "Identifier") {
    return { kind: "none" };
  }
  const method = callee.property.name;
  if (method === "parse" && callee.object.type === "Identifier" && callee.object.name === "JSON") {
    return { kind: "json-parser", name: "JSON.parse" };
  }
  if (Arr.contains(RAW_READ_FUNCTIONS, method)) {
    return { kind: "raw-read" };
  }
  return classifyRegexMemberCall(method, callee, args);
};

const classifyCall = (node: ESTree.CallExpression): CallClassification => {
  if (node.callee.type === "MemberExpression") {
    return classifyMemberCall(node.callee, node.arguments);
  }
  if (node.callee.type !== "Identifier") {
    return { kind: "none" };
  }
  if (node.callee.name === "parseJson") {
    return { kind: "json-parser", name: "parseJson" };
  }
  if (Arr.contains(RAW_READ_FUNCTIONS, node.callee.name)) {
    return { kind: "raw-read" };
  }
  return { kind: "none" };
};

const parserIn = (signals: FileSignals, format: Format): Option.Option<string> => {
  const fromModule = pipe(
    Rec.get(PARSER_MODULES, format),
    Option.getOrElse((): readonly string[] => []),
    Arr.findFirst((module) => Arr.contains(signals.imported, module)),
  );
  if (Option.isSome(fromModule)) {
    return fromModule;
  }
  if (format === "json") {
    return Arr.head(signals.jsonParserCalls);
  }
  return Option.none();
};

const regexMethodIn = (signals: FileSignals, entry: EcosystemFile): Option.Option<string> => {
  const usesOfficial = pipe(
    entry.officialModules,
    Arr.some((module) => Arr.contains(signals.imported, module)),
  );
  if (usesOfficial && !signals.hasRawRead) {
    return Option.none();
  }
  return pipe(
    signals.regexCalls,
    Arr.findFirst((call) => isRegexExpression(call.target, signals.regexBindings)),
    Option.map((call) => call.method),
  );
};

const diagnosticFor = (signals: FileSignals, candidate: Candidate): Option.Option<string> => {
  const { name, entry } = candidate;
  const parser = parserIn(signals, entry.format);
  if (Option.isSome(parser)) {
    return Option.some(
      `${name} has an official reader: ${entry.reader}. Read it with that instead of parsing it with ${parser.value}, so that the file means what its own tool says it means.`,
    );
  }
  return pipe(
    regexMethodIn(signals, entry),
    Option.map(
      (method) =>
        `${name} has an official reader: ${entry.reader}. Use it instead of matching raw text with .${method}(), so comments, formatting, and tool semantics stay intact.`,
    ),
  );
};

const problemsWith =
  (signals: FileSignals) =>
  (candidate: Candidate): readonly Problem[] =>
    pipe(
      diagnosticFor(signals, candidate),
      Option.map((message) => ({ node: candidate.node, message })),
      Option.toArray,
    );

const regexBindingNameOf = (node: ESTree.VariableDeclarator): Option.Option<string> => {
  if (
    node.id.type === "Identifier" &&
    Predicate.isNotNullish(node.init) &&
    isRegexNode(node.init)
  ) {
    return Option.some(node.id.name);
  }
  return Option.none();
};

/** @hime5 msch.ecosystem-readers.rule */
export const ecosystemReaders: Rule = {
  meta: { type: "problem" },
  create: (context) => {
    const imported: string[] = [];
    const jsonParserCalls: string[] = [];
    const regexBindings = new Set<string>();
    const regexCalls: RegexCall[] = [];
    const candidates: Candidate[] = [];
    let hasRawRead = false;
    const recordCandidate = (node: ESTree.Node, text: string): void => {
      const found = matchCandidate(node, text);
      if (Option.isSome(found)) {
        candidates.push(found.value);
      }
    };
    return {
      ImportDeclaration: (node): void => {
        imported.push(node.source.value);
      },
      VariableDeclarator: (node): void => {
        const name = regexBindingNameOf(node);
        if (Option.isSome(name)) {
          regexBindings.add(name.value);
        }
      },
      CallExpression: (node): void => {
        const classified = classifyCall(node);
        if (classified.kind === "json-parser") {
          jsonParserCalls.push(classified.name);
        } else if (classified.kind === "raw-read") {
          hasRawRead = true;
        } else if (classified.kind === "regex") {
          regexCalls.push(classified.call);
        }
      },
      Literal: (node): void => {
        if (Predicate.isString(node.value)) {
          recordCandidate(node, node.value);
        }
      },
      TemplateElement: (node): void => {
        recordCandidate(node, node.value.raw);
      },
      "Program:exit": (): void => {
        const signals = { imported, jsonParserCalls, regexBindings, regexCalls, hasRawRead };
        for (const problem of pipe(candidates, Arr.flatMap(problemsWith(signals)))) {
          context.report({ ...problem });
        }
      },
    };
  },
};
