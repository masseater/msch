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

/**
 * Rule that flags lint settings which pick deploy entries out by a glob instead of letting msch
 * find them.
 * @hime5 msch.deploy-entry-patterns.rule
 */
const RULE: RuleName = "deploy-entry-pattern";

/**
 * Fallow settings whose globs mark files as entry points, the places a deploy entry could be named
 * by hand.
 * @hime5 msch.deploy-entry-patterns.fallow-keys
 */
const FALLOW_KEYS = ["entry", "entryPoints", "supportEntry", "dynamicallyLoaded", "alwaysUsed"];

/**
 * Vite+ settings whose globs list files, where a deploy entry could be named by hand.
 * @hime5 msch.deploy-entry-patterns.vite-keys
 */
const VITE_KEYS = ["files"];

/**
 * Recognizes a standalone fallow config or fallow plugin file by its path.
 * @hime5 msch.deploy-entry-patterns.fallow-config-file
 */
const FALLOW_CONFIG = /(?:^|\/)(?:\.fallowrc\.jsonc?|fallow-plugin-[^/]+\.jsonc?)$/u;

/**
 * Recognizes a Vite config file by its path.
 * @hime5 msch.deploy-entry-patterns.vite-config-file
 */
const VITE_CONFIG = /(?:^|\/)vite\.config\.[cm]?ts$/u;

/**
 * Finds one brace alternation in a glob, so each alternative can be tried on its own.
 * @hime5 msch.deploy-entry-patterns.brace-group
 */
const BRACE_GROUP = /\{(?<options>[^{}]*)\}/u;

/**
 * Separates the alternatives inside a glob brace group.
 * @hime5 msch.deploy-entry-patterns.option-separator
 */
const OPTION_SEPARATOR = ",";

/**
 * Splitting a glob on brace groups yields literal text and alternatives in turn, so they are read
 * two at a time.
 * @hime5 msch.deploy-entry-patterns.pair
 */
const PAIR = 2;

/**
 * Prefix that turns a glob into an exclusion, which never selects an entry.
 * @hime5 msch.deploy-entry-patterns.negated
 */
const NEGATED = "!";

/**
 * Workspace path that pnpm uses for the repository root.
 * @hime5 msch.deploy-entry-patterns.root-workspace
 */
const ROOT_WORKSPACE = ".";

/**
 * Fallow JSON is parsed inside parentheses, which shifts every offset by one character.
 * @hime5 msch.deploy-entry-patterns.wrap-offset
 */
const WRAP_OFFSET = 1;

/**
 * Offset for sources parsed as they are written.
 * @hime5 msch.deploy-entry-patterns.no-offset
 */
const NO_OFFSET = 0;

/**
 * How many config files are read at once while looking for hand-picked deploy entries.
 * @hime5 msch.deploy-entry-patterns.read-concurrency
 */
const READ_CONCURRENCY = 8;

/**
 * Explains that deploy entries move with the code and that msch already hands every Alchemy main to
 * fallow.
 * @hime5 msch.deploy-entry-patterns.message
 */
const MESSAGE =
  "selects deploy entries by their name or location. A deploy entry is the file that an Alchemy resource names in main, and its name and place change with the code. Use workspaceSettings().lint.deployEntries in lint settings; msch hands every main to fallow by itself.";

/**
 * Reads the key of an object property in the parsed config, whether written as a name or a string.
 */
const decodeKey = Schema.decodeUnknownOption(KeySchema);

/** A glob written in a config file, with where it starts so the finding can point at it. */
interface Pattern {
  readonly text: string;
  readonly start: number;
}

/**
 * How one kind of config file holds entry globs: which keys, which sections, how to parse it and
 * which directories the globs are relative to.
 */
interface ConfigKind {
  readonly keys: readonly string[];
  readonly sections: (program: unknown) => readonly unknown[];
  readonly offset: number;
  readonly sourceOf: (text: string) => string;
  readonly bases: (directory: string, workspaces: readonly string[]) => readonly string[];
}

/** Treats the entire parsed program as the one section that holds entry settings. */
const whole = (program: unknown): readonly unknown[] => [program];

/**
 * A standalone fallow config, whose globs apply to its directory and every workspace.
 * @hime5 msch.deploy-entry-patterns.fallow-kind
 */
const FALLOW: ConfigKind = {
  keys: FALLOW_KEYS,
  sections: whole,
  offset: WRAP_OFFSET,
  sourceOf: (text) => `(${text})`,
  bases: (directory, workspaces) => [directory, ...workspaces],
};

/**
 * A Vite config, whose file globs apply only to its own directory.
 * @hime5 msch.deploy-entry-patterns.vite-kind
 */
const VITE: ConfigKind = {
  keys: VITE_KEYS,
  sections: whole,
  offset: NO_OFFSET,
  sourceOf: (text) => text,
  bases: (directory) => [directory],
};

/**
 * The fallow section inside a Vite config, whose globs apply to its directory and every workspace.
 * @hime5 msch.deploy-entry-patterns.fallow-in-vite-kind
 */
const FALLOW_IN_VITE: ConfigKind = {
  keys: FALLOW_KEYS,
  sections: keyValues("fallow"),
  offset: NO_OFFSET,
  sourceOf: (text) => text,
  bases: (directory, workspaces) => [directory, ...workspaces],
};

/** Tells whether a syntax node is a property whose value lists entry globs. */
const isPatternProperty =
  (keys: readonly string[]) =>
  (node: Readonly<Record<string, unknown>>): boolean =>
    node["type"] === "Property" &&
    pipe(
      decodeKey(node["key"]),
      Option.exists((key) => Arr.contains(keys, keyName(key))),
    );

/** Collects every entry glob under a syntax node. */
const patternsIn =
  (keys: readonly string[]) =>
  (node: unknown): readonly Pattern[] => {
    if (Predicate.isReadonlyObject(node) && isPatternProperty(keys)(node)) {
      return stringsIn(node["value"]);
    }
    return pipe(childrenOf(node), Arr.flatMap(patternsIn(keys)));
  };

/** Turns a literal part and its brace alternatives into each spelled-out string. */
const choicesOf = ([literal = "", options]: readonly string[]): readonly string[] =>
  pipe(
    Option.fromUndefinedOr(options),
    Option.map(Str.split(OPTION_SEPARATOR)),
    Option.getOrElse((): readonly string[] => [""]),
    Arr.map((option) => `${literal}${option}`),
  );

/** Spells out every string a glob with several brace groups can stand for. */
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

/** Expands the brace groups of a glob, because git pathspecs do not understand them. */
const expanded = (pattern: string): readonly string[] =>
  combined(Arr.chunksOf(Str.split(pattern, BRACE_GROUP), PAIR));

/** Where a glob is evaluated and which files are the deploy entries it must not select alone. */
interface Selection {
  readonly root: string;
  readonly bases: readonly string[];
  readonly entries: readonly string[];
}

/**
 * Tells whether every file a glob matches is a deploy entry, which means the glob was written to
 * name them.
 */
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

/**
 * One config file to inspect, with the workspaces and deploy entries its globs are judged against.
 */
interface ConfigRequest {
  readonly root: string;
  readonly file: string;
  readonly kind: ConfigKind;
  readonly workspaces: readonly string[];
  readonly entries: readonly string[];
}

/** Parses a config file and returns the entry globs it holds. */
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

/** Reports each glob in one config file that selects only deploy entries. */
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

/**
 * Finds lint settings that name deploy entries by glob, which break whenever an entry moves.
 * @internal
 */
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
