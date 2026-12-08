import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Predicate, Schema, String as Str, pipe } from "effect";
import { parse } from "vite-plus";

import { positionOf } from "#/shared/lib/text-position.ts";
import {
  childrenOf,
  deployEntries,
  keyName,
  keyValues,
  KeySchema,
  stringsIn,
  workspaceDirectories,
} from "#/shared/workspace/index.ts";

/** @hime5 msch.deploy-entry-patterns.rule Rule that flags lint settings which pick deploy entries out by a glob instead of letting msch find them. */
const RULE: RuleName = "deploy-entry-pattern";

/** @hime5 msch.deploy-entry-patterns.fallow-keys Fallow settings whose globs mark files as entry points, the places a deploy entry could be named by hand. */
const FALLOW_KEYS = ["entry", "entryPoints", "supportEntry", "dynamicallyLoaded", "alwaysUsed"];

/** @hime5 msch.deploy-entry-patterns.vite-keys Vite+ settings whose globs list files, where a deploy entry could be named by hand. */
const VITE_KEYS = ["files"];

/** @hime5 msch.deploy-entry-patterns.fallow-config-file Recognizes a standalone fallow config or fallow plugin file by its path. */
const FALLOW_CONFIG = /(?:^|\/)(?:\.fallowrc\.jsonc?|fallow-plugin-[^/]+\.jsonc?)$/u;

/** @hime5 msch.deploy-entry-patterns.vite-config-file Recognizes a Vite config file by its path. */
const VITE_CONFIG = /(?:^|\/)vite\.config\.[cm]?ts$/u;

/** @hime5 msch.deploy-entry-patterns.brace-group Finds one brace alternation in a glob, so each alternative can be tried on its own. */
const BRACE_GROUP = /\{(?<options>[^{}]*)\}/u;

/** @hime5 msch.deploy-entry-patterns.option-separator Separates the alternatives inside a glob brace group. */
const OPTION_SEPARATOR = ",";

/** @hime5 msch.deploy-entry-patterns.pair Splitting a glob on brace groups yields literal text and alternatives in turn, so they are read two at a time. */
const PAIR = 2;

/** @hime5 msch.deploy-entry-patterns.negated Prefix that turns a glob into an exclusion, which never selects an entry. */
const NEGATED = "!";

/** @hime5 msch.deploy-entry-patterns.root-workspace Workspace path that pnpm uses for the repository root. */
const ROOT_WORKSPACE = ".";

/** @hime5 msch.deploy-entry-patterns.wrap-offset Fallow JSON is parsed inside parentheses, which shifts every offset by one character. */
const WRAP_OFFSET = 1;

/** @hime5 msch.deploy-entry-patterns.no-offset Offset for sources parsed as they are written. */
const NO_OFFSET = 0;

/** @hime5 msch.deploy-entry-patterns.read-concurrency How many config files are read at once while looking for hand-picked deploy entries. */
const READ_CONCURRENCY = 8;

/** @hime5 msch.deploy-entry-patterns.message Explains that deploy entries move with the code and that msch already hands every Alchemy main to fallow. */
const MESSAGE =
  "selects deploy entries by their name or location. A deploy entry is the file that an Alchemy resource names in main, and its name and place change with the code. Use workspaceSettings().lint.deployEntries in lint settings; msch hands every main to fallow by itself.";

const decodeKey = Schema.decodeUnknownOption(KeySchema);

interface Pattern {
  readonly text: string;
  readonly start: number;
}

interface ConfigKind {
  readonly keys: readonly string[];
  readonly sections: (program: unknown) => readonly unknown[];
  readonly offset: number;
  readonly sourceOf: (text: string) => string;
  readonly bases: (directory: string, workspaces: readonly string[]) => readonly string[];
}

const whole = (program: unknown): readonly unknown[] => [program];

/** @hime5 msch.deploy-entry-patterns.fallow-kind A standalone fallow config, whose globs apply to its directory and every workspace. */
const FALLOW: ConfigKind = {
  keys: FALLOW_KEYS,
  sections: whole,
  offset: WRAP_OFFSET,
  sourceOf: (text) => `(${text})`,
  bases: (directory, workspaces) => [directory, ...workspaces],
};

/** @hime5 msch.deploy-entry-patterns.vite-kind A Vite config, whose file globs apply only to its own directory. */
const VITE: ConfigKind = {
  keys: VITE_KEYS,
  sections: whole,
  offset: NO_OFFSET,
  sourceOf: (text) => text,
  bases: (directory) => [directory],
};

/** @hime5 msch.deploy-entry-patterns.fallow-in-vite-kind The fallow section inside a Vite config, whose globs apply to its directory and every workspace. */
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
        if (FALLOW_CONFIG.test(file)) {
          return [{ file, kind: FALLOW }];
        }
        if (VITE_CONFIG.test(file)) {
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
