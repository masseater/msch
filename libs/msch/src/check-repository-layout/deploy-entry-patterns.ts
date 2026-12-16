import { baseName } from "@r_masseater/quinvaro/path";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Predicate, Schema, String as Str, pipe } from "effect";
import { parse } from "vite-plus";

import { positionOf } from "#/text-position.ts";
import {
  childrenOf,
  deployEntries,
  keyName,
  keyValues,
  KeySchema,
  stringsIn,
  workspaceDirectories,
} from "#/workspace/index.ts";

/** @hime5 msch.deploy-entry-patterns.rule */
const RULE: RuleName = "deploy-entry-pattern";

/** @hime5 msch.deploy-entry-patterns.fallow-keys */
const FALLOW_KEYS = ["entry", "entryPoints", "supportEntry", "dynamicallyLoaded", "alwaysUsed"];

/** @hime5 msch.deploy-entry-patterns.vite-keys */
const VITE_KEYS = ["files"];

/** @hime5 msch.deploy-entry-patterns.vite-config-names */
const VITE_CONFIG_NAMES = new Set(["vite.config.ts", "vite.config.mts", "vite.config.cts"]);

/** @hime5 msch.deploy-entry-patterns.fallow-rc-names */
const FALLOW_RC_NAMES = new Set([".fallowrc.json", ".fallowrc.jsonc"]);

/** @hime5 msch.deploy-entry-patterns.brace-group */
const BRACE_GROUP = /\{(?<options>[^{}]*)\}/u;

const isFallowConfig = (file: string): boolean => {
  const base = baseName(file);
  return (
    FALLOW_RC_NAMES.has(base) ||
    (Str.startsWith("fallow-plugin-")(base) &&
      (Str.endsWith(".json")(base) || Str.endsWith(".jsonc")(base)))
  );
};

const isViteConfig = (file: string): boolean => VITE_CONFIG_NAMES.has(baseName(file));

/** @hime5 msch.deploy-entry-patterns.option-separator */
const OPTION_SEPARATOR = ",";

/** @hime5 msch.deploy-entry-patterns.pair */
const PAIR = 2;

/** @hime5 msch.deploy-entry-patterns.negated */
const NEGATED = "!";

/** @hime5 msch.deploy-entry-patterns.root-workspace */
const ROOT_WORKSPACE = ".";

/** @hime5 msch.deploy-entry-patterns.wrap-offset */
const WRAP_OFFSET = 1;

/** @hime5 msch.deploy-entry-patterns.no-offset */
const NO_OFFSET = 0;

/** @hime5 msch.deploy-entry-patterns.read-concurrency */
const READ_CONCURRENCY = 8;

/** @hime5 msch.deploy-entry-patterns.message */
const MESSAGE =
  "selects deploy entries by their name or location. A deploy entry is the file that an Alchemy resource names in main, and its name and place change with the code. Use workspaceSettings().lint.deployEntries in lint settings; msch hands every main to fallow by itself.";

const decodeKey = Schema.decodeUnknownOption(KeySchema);

/** @hime5 msch.deploy-entry-patterns.pattern */
interface Pattern {
  readonly text: string;
  readonly start: number;
}

/** @hime5 msch.deploy-entry-patterns.config-kind */
interface ConfigKind {
  readonly keys: readonly string[];
  readonly sections: (program: unknown) => readonly unknown[];
  readonly offset: number;
  readonly sourceOf: (text: string) => string;
  readonly bases: (directory: string, workspaces: readonly string[]) => readonly string[];
}

const whole = (program: unknown): readonly unknown[] => [program];

/** @hime5 msch.deploy-entry-patterns.fallow-kind */
const FALLOW: ConfigKind = {
  keys: FALLOW_KEYS,
  sections: whole,
  offset: WRAP_OFFSET,
  sourceOf: (text) => `(${text})`,
  bases: (directory, workspaces) => [directory, ...workspaces],
};

/** @hime5 msch.deploy-entry-patterns.vite-kind */
const VITE: ConfigKind = {
  keys: VITE_KEYS,
  sections: whole,
  offset: NO_OFFSET,
  sourceOf: (text) => text,
  bases: (directory) => [directory],
};

/** @hime5 msch.deploy-entry-patterns.fallow-in-vite-kind */
const FALLOW_IN_VITE: ConfigKind = {
  keys: FALLOW_KEYS,
  sections: keyValues("fallow"),
  offset: NO_OFFSET,
  sourceOf: (text) => text,
  bases: (directory, workspaces) => [directory, ...workspaces],
};

const isPatternProperty =
  (keys: readonly string[]) =>
  (node: Readonly<Record<string, unknown>>): boolean =>
    node["type"] === "Property" &&
    pipe(
      decodeKey(node["key"]),
      Option.exists((key) => Arr.contains(keys, keyName(key))),
    );

const patternsIn =
  (keys: readonly string[]) =>
  (node: unknown): readonly Pattern[] => {
    if (Predicate.isReadonlyObject(node) && isPatternProperty(keys)(node)) {
      return stringsIn(node["value"]);
    }
    return pipe(childrenOf(node), Arr.flatMap(patternsIn(keys)));
  };

const choicesOf = ([literal = "", options]: readonly string[]): readonly string[] =>
  pipe(
    Option.fromUndefinedOr(options),
    Option.map(Str.split(OPTION_SEPARATOR)),
    Option.getOrElse((): readonly string[] => [""]),
    Arr.map((option) => `${literal}${option}`),
  );

const combined = (chunks: readonly (readonly string[])[]): readonly string[] =>
  Arr.matchLeft(chunks, {
    onEmpty: (): readonly string[] => [""],
    onNonEmpty: (head, tail) =>
      pipe(
        choicesOf(head),
        Arr.flatMap((choice) =>
          pipe(
            combined(tail),
            Arr.map((rest) => `${choice}${rest}`),
          ),
        ),
      ),
  });

const expanded = (pattern: string): readonly string[] =>
  combined(Arr.chunksOf(Str.split(pattern, BRACE_GROUP), PAIR));

/** @hime5 msch.deploy-entry-patterns.selection */
interface Selection {
  readonly root: string;
  readonly bases: readonly string[];
  readonly entries: readonly string[];
}

const selectsOnlyDeployEntries = Effect.fn("selectsOnlyDeployEntries")(
  function* selectsOnlyDeployEntries({ root, bases, entries }: Selection, pattern: Pattern) {
    const files = yield* RepositoryFiles;
    const pathspecs = pipe(
      bases,
      Arr.flatMap((base) =>
        pipe(
          expanded(pattern.text),
          Arr.map((spec) => `:(glob)${files.join(base, spec)}`),
        ),
      ),
    );
    const matched = yield* files.matchingFiles(root, pathspecs);
    const selects =
      Arr.isReadonlyArrayNonEmpty(matched) &&
      pipe(
        matched,
        Arr.every((file) => Arr.contains(entries, file)),
      );
    return Option.liftPredicate(pattern, () => selects);
  },
);

/** @hime5 msch.deploy-entry-patterns.config-request */
interface ConfigRequest {
  readonly root: string;
  readonly file: string;
  readonly kind: ConfigKind;
  readonly workspaces: readonly string[];
  readonly entries: readonly string[];
}

const patternsOf = Effect.fn("patternsOf")(function* patternsOf(
  file: string,
  text: string,
  kind: ConfigKind,
) {
  const parsed = yield* Effect.promise(() =>
    parse(`${file}.ts`, kind.sourceOf(text), { lang: "ts" }),
  );
  return pipe(
    kind.sections(parsed.program),
    Arr.flatMap(patternsIn(kind.keys)),
    Arr.filter(({ text: pattern }) => !Str.startsWith(NEGATED)(pattern)),
  );
});

const problemsIn = Effect.fn("problemsIn")(function* problemsIn(request: ConfigRequest) {
  const { root, file, kind, workspaces, entries } = request;
  const files = yield* RepositoryFiles;
  const path = files.join(root, file);
  const text = yield* files.readFile(path);
  if (Option.isNone(text)) {
    return [];
  }
  const patterns = yield* patternsOf(file, text.value, kind);
  const selection = { root, bases: kind.bases(files.dirname(file), workspaces), entries };
  const flagged = yield* Effect.forEach(
    patterns,
    (pattern) => selectsOnlyDeployEntries(selection, pattern),
    {
      concurrency: 1,
    },
  );
  return pipe(
    Arr.getSomes(flagged),
    Arr.map(({ text: pattern, start }): Problem => ({
      file: path,
      ...positionOf(text.value)(start - kind.offset),
      rule: RULE,
      message: `${pattern} ${MESSAGE}`,
    })),
  );
});

/** @internal */
export const checkDeployEntryPatterns = Effect.fn("checkDeployEntryPatterns")(
  function* checkDeployEntryPatterns(root: string) {
    const files = yield* RepositoryFiles;
    const entries = yield* deployEntries(root);
    if (!Arr.isReadonlyArrayNonEmpty(entries)) {
      return [];
    }
    const listed = yield* files.listedFiles(root);
    const declared = yield* workspaceDirectories(root);
    const workspaces = pipe(
      declared,
      Arr.filter((workspace) => workspace !== ROOT_WORKSPACE),
    );
    const configs = pipe(
      listed,
      Arr.flatMap((file) => {
        if (isFallowConfig(file)) {
          return [{ file, kind: FALLOW }];
        }
        if (isViteConfig(file)) {
          return [
            { file, kind: VITE },
            { file, kind: FALLOW_IN_VITE },
          ];
        }
        return [];
      }),
    );
    const found = yield* Effect.forEach(
      configs,
      ({ file, kind }) => problemsIn({ root, file, kind, workspaces, entries }),
      { concurrency: READ_CONCURRENCY },
    );
    return Arr.flatten(found);
  },
);
