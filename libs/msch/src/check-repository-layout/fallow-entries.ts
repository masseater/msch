import { baseName, parent } from "@r_masseater/quinvaro";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Predicate, Schema, String as Str, pipe } from "effect";
import { parse } from "vite-plus";

import { hasBraceWildcard as hasWildcard } from "#/path-existence.ts";
import { positionOf } from "#/text-position.ts";
import {
  childrenOf,
  keyName,
  keyValues,
  KeySchema,
  launchedEntries,
  stringsIn,
  workspaceDirectories,
} from "#/workspace/index.ts";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.fallow-entries.rule */
const RULE: RuleName = "listed-entry";

/** @hime5 msch.fallow-entries.entry-keys */
const ENTRY_KEYS = ["entry", "entryPoints", "supportEntry"];

/** @hime5 msch.fallow-entries.fallow-rc-names */
const FALLOW_RC_NAMES = new Set([".fallowrc.json", ".fallowrc.jsonc"]);

/** @hime5 msch.fallow-entries.vite-config-names */
const VITE_CONFIG_NAMES = new Set(["vite.config.ts", "vite.config.mts", "vite.config.cts"]);

/** @hime5 msch.fallow-entries.fallow-section */
const FALLOW_SECTION = "fallow";

/** @hime5 msch.fallow-entries.no-offset */
const NO_OFFSET = 0;

/** @hime5 msch.fallow-entries.separator */
const SEPARATOR = "/";

/** @hime5 msch.fallow-entries.wrap-offset */
const WRAP_OFFSET = 1;

/** @hime5 msch.fallow-entries.read-concurrency */
const READ_CONCURRENCY = 8;

const isJsonFile = (name: string): boolean =>
  Str.endsWith(".json")(name) || Str.endsWith(".jsonc")(name);

const isFallowConfig = (file: string): boolean => {
  const base = baseName(file);
  if (FALLOW_RC_NAMES.has(base)) {
    return true;
  }
  if (Str.startsWith("fallow-plugin-")(base) && isJsonFile(base)) {
    return true;
  }
  const dir = parent(file);
  return (dir === ".fallow/plugins" || Str.endsWith("/.fallow/plugins")(dir)) && isJsonFile(base);
};

const isViteConfig = (file: string): boolean => VITE_CONFIG_NAMES.has(baseName(file));

const decodeKey = Schema.decodeUnknownOption(KeySchema);

/** @hime5 msch.fallow-entries.pattern */
interface Pattern {
  readonly text: string;
  readonly start: number;
}

const isEntryProperty = (node: Readonly<Record<string, unknown>>): boolean =>
  node["type"] === "Property" &&
  pipe(
    decodeKey(node["key"]),
    Option.exists((key) => Arr.contains(ENTRY_KEYS, keyName(key))),
  );

const entryPatternsIn = (node: unknown): readonly Pattern[] => {
  if (Predicate.isReadonlyObject(node) && isEntryProperty(node)) {
    return pipe(
      stringsIn(node["value"]),
      Arr.map(({ text, start }) => ({ text, start: start - WRAP_OFFSET })),
    );
  }
  return pipe(childrenOf(node), Arr.flatMap(entryPatternsIn));
};

const namesOneFile =
  (directories: readonly string[]) =>
  ({ text }: Pattern): boolean =>
    pipe(
      directories,
      Arr.some((directory) => Str.startsWith(`${directory}${SEPARATOR}`)(text)),
    ) ||
    (Str.includes(SEPARATOR)(text) && !hasWildcard(text));

/** @hime5 msch.fallow-entries.source */
interface Source {
  readonly code: string;
  readonly offset: number;
  readonly sections: (program: unknown) => readonly unknown[];
}

const sourceOf = (file: string, text: string): Source => {
  if (isViteConfig(file)) {
    return { code: text, offset: NO_OFFSET, sections: keyValues(FALLOW_SECTION) };
  }
  return { code: `(${text})`, offset: WRAP_OFFSET, sections: (program) => [program] };
};

/** @hime5 msch.fallow-entries.scan */
interface Scan {
  readonly root: string;
  readonly directories: readonly string[];
  readonly launched: readonly string[];
}

/** @hime5 msch.fallow-entries.glob-pathspec */
const GLOB_PATHSPEC = ":(glob)";

/** @hime5 msch.fallow-entries.negation */
const NEGATION = "!";

/** @hime5 msch.fallow-entries.listed-message */
const LISTED_MESSAGE =
  "names files one by one. Let fallow find the file through what declares it: package.json bin and exports, a tool's config file, or the main of the Alchemy resource that deploys it.";

/** @hime5 msch.fallow-entries.launched-message */
const LAUNCHED_MESSAGE =
  "matches only files that msch already makes entries because a plugin's hooks.json or plugin.json or a command in SKILL.md starts them. Remove it.";

const startsOnlyLaunched = Effect.fn(function* startsOnlyLaunched(
  scan: Scan,
  directory: string,
  pattern: string,
) {
  if (Str.startsWith(NEGATION)(pattern)) {
    return false;
  }
  const files = yield* RepositoryFiles;
  const matched = yield* files.matchingFiles(files.join(scan.root, directory), [
    `${GLOB_PATHSPEC}${pattern}`,
  ]);
  const inRoot = pipe(
    matched,
    Arr.map((file) => files.relative(scan.root, files.join(scan.root, directory, file))),
  );
  return (
    Arr.isReadonlyArrayNonEmpty(inRoot) &&
    pipe(
      inRoot,
      Arr.every((file) => Arr.contains(scan.launched, file)),
    )
  );
});

const messageOf = Effect.fn(function* messageOf(scan: Scan, directory: string, pattern: Pattern) {
  if (namesOneFile(scan.directories)(pattern)) {
    return Option.some(LISTED_MESSAGE);
  }
  const launched = yield* startsOnlyLaunched(scan, directory, pattern.text);
  return Option.liftPredicate(LAUNCHED_MESSAGE, () => launched);
});

/** @hime5 msch.fallow-entries.located */
interface Located {
  readonly path: string;
  readonly text: string;
  readonly offset: number;
}

const problemsOf = (
  located: Located,
  patterns: readonly Pattern[],
  messages: readonly Option.Option<string>[],
): readonly Problem[] =>
  pipe(
    Arr.zip(patterns, messages),
    Arr.flatMap(([pattern, message]) =>
      pipe(
        Option.toArray(message),
        Arr.map((shown): Problem => ({
          file: located.path,
          ...positionOf(located.text)(pattern.start + WRAP_OFFSET - located.offset),
          rule: RULE,
          message: `${pattern.text} ${shown}`,
        })),
      ),
    ),
  );

const problemsIn = Effect.fn(function* problemsIn(scan: Scan, file: string) {
  const files = yield* RepositoryFiles;
  const path = files.join(scan.root, file);
  const text = yield* files.readFile(path);
  if (Option.isNone(text)) {
    return [];
  }
  const source = sourceOf(file, text.value);
  const parsed = yield* Effect.promise(() => parse(`${file}.ts`, source.code, { lang: "ts" }));
  const patterns = pipe(source.sections(parsed.program), Arr.flatMap(entryPatternsIn));
  const messages = yield* Effect.forEach(
    patterns,
    (pattern) => messageOf(scan, parent(file), pattern),
    { concurrency: READ_CONCURRENCY },
  );
  return problemsOf({ path, text: text.value, offset: source.offset }, patterns, messages);
});

/** @internal */
export const checkFallowEntries = Effect.fn(function* checkFallowEntries(root: string) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const scan: Scan = {
    root,
    directories: yield* workspaceDirectories(root),
    launched: yield* launchedEntries(root),
  };
  const found = yield* Effect.forEach(
    pipe(
      listed,
      Arr.filter((file) => isFallowConfig(file) || isViteConfig(file)),
    ),
    (file) => problemsIn(scan, file),
    { concurrency: READ_CONCURRENCY },
  );
  return Arr.flatten(found);
});
