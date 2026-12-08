import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Predicate, Schema, String as Str, pipe } from "effect";
import { parse } from "vite-plus";

import { positionOf } from "#/shared/lib/text-position.ts";
import {
  childrenOf,
  keyName,
  keyValues,
  KeySchema,
  stringsIn,
  workspaceDirectories,
} from "#/shared/workspace/index.ts";

/**
 * Rule name under which a fallow entry that lists files one by one is reported.
 * @hime5 msch.fallow-entries.rule
 */
const RULE: RuleName = "listed-entry";

/**
 * Config properties through which fallow is told where a project starts, which are the places
 * searched for hand-listed files.
 * @hime5 msch.fallow-entries.entry-keys
 */
const ENTRY_KEYS = ["entry", "entryPoints", "supportEntry"];

/**
 * Matches the paths of fallow's own config and plugin files, whose entries are checked.
 * @hime5 msch.fallow-entries.fallow-config
 */
const FALLOW_CONFIG =
  /(?:^|\/)(?:\.fallowrc\.jsonc?|fallow-plugin-[^/]+\.jsonc?|\.fallow\/plugins\/[^/]+\.jsonc?)$/u;

/**
 * Matches the paths of vite.config files, whose fallow section may also declare entries.
 * @hime5 msch.fallow-entries.vite-config
 */
const VITE_CONFIG = /(?:^|\/)vite\.config\.[cm]?ts$/u;

/**
 * Key of the vite.config section that holds fallow settings.
 * @hime5 msch.fallow-entries.fallow-section
 */
const FALLOW_SECTION = "fallow";

/**
 * Shift applied to positions of a vite.config, which is parsed as written.
 * @hime5 msch.fallow-entries.no-offset
 */
const NO_OFFSET = 0;

/**
 * Glob characters that mark an entry as a pattern rather than one named file.
 * @hime5 msch.fallow-entries.wildcard
 */
const WILDCARD = /[*?{[]/u;

/**
 * Path separator used to tell whether an entry points into a directory.
 * @hime5 msch.fallow-entries.separator
 */
const SEPARATOR = "/";

/**
 * Shift caused by the parenthesis a JSON config is wrapped in so it parses as an expression.
 * @hime5 msch.fallow-entries.wrap-offset
 */
const WRAP_OFFSET = 1;

/**
 * How many config files are read and parsed at once.
 * @hime5 msch.fallow-entries.read-concurrency
 */
const READ_CONCURRENCY = 8;

/** Reads the key of a parsed property node, if it is an identifier or a string literal. */
const decodeKey = Schema.decodeUnknownOption(KeySchema);

/** An entry string found in a config, with its offset in the parsed source. */
interface Pattern {
  readonly text: string;
  readonly start: number;
}

/** Tells whether a parsed node is a property that declares fallow entries. */
const isEntryProperty = (node: Readonly<Record<string, unknown>>): boolean =>
  node["type"] === "Property" &&
  pipe(
    decodeKey(node["key"]),
    Option.exists((key) => Arr.contains(ENTRY_KEYS, keyName(key))),
  );

/** Collects every entry string declared anywhere under a parsed node. */
const entryPatternsIn = (node: unknown): readonly Pattern[] => {
  if (Predicate.isReadonlyObject(node) && isEntryProperty(node)) {
    return pipe(
      stringsIn(node["value"]),
      Arr.map(({ text, start }) => ({ text, start: start - WRAP_OFFSET })),
    );
  }
  return pipe(childrenOf(node), Arr.flatMap(entryPatternsIn));
};

/**
 * Tells whether an entry points at a single file inside a workspace instead of a glob that fallow
 * should resolve.
 */
const namesOneFile =
  (directories: readonly string[]) =>
  ({ text }: Pattern): boolean =>
    pipe(
      directories,
      Arr.some((directory) => Str.startsWith(`${directory}${SEPARATOR}`)(text)),
    ) ||
    (Str.includes(SEPARATOR)(text) && !WILDCARD.test(text));

/**
 * Code to parse for one config file, how its positions are shifted and where its fallow settings
 * sit.
 */
interface Source {
  readonly code: string;
  readonly offset: number;
  readonly sections: (program: unknown) => readonly unknown[];
}

/**
 * Prepares a vite.config or a JSON fallow config for parsing, wrapping JSON so it reads as an
 * expression.
 */
const sourceOf = (file: string, text: string): Source => {
  if (VITE_CONFIG.test(file)) {
    return { code: text, offset: NO_OFFSET, sections: keyValues(FALLOW_SECTION) };
  }
  return { code: `(${text})`, offset: WRAP_OFFSET, sections: (program) => [program] };
};

/** Reports the entries of one config file that list files by hand. */
const problemsIn = Effect.fn("problemsIn")(function* problemsIn(
  root: string,
  file: string,
  directories: readonly string[],
) {
  const files = yield* RepositoryFiles;
  const path = files.join(root, file);
  const text = yield* files.readFile(path);
  if (Option.isNone(text)) {
    return [];
  }
  const source = sourceOf(file, text.value);
  const parsed = yield* Effect.promise(() => parse(`${file}.ts`, source.code, { lang: "ts" }));
  return pipe(
    source.sections(parsed.program),
    Arr.flatMap(entryPatternsIn),
    Arr.filter(namesOneFile(directories)),
    Arr.map(({ text: pattern, start }): Problem => ({
      file: path,
      ...positionOf(text.value)(start + WRAP_OFFSET - source.offset),
      rule: RULE,
      message: `${pattern} names files one by one. Let fallow find the file through what declares it: package.json bin and exports, a tool's config file, or the main of the Alchemy resource that deploys it.`,
    })),
  );
});

/**
 * Finds fallow entries that list files one by one, which should be found through package exports,
 * tool configs or deploy resources instead.
 * @internal
 */
export const checkFallowEntries = Effect.fn("checkFallowEntries")(function* checkFallowEntries(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const directories = yield* workspaceDirectories(root);
  const found = yield* Effect.forEach(
    pipe(
      listed,
      Arr.filter((file) => FALLOW_CONFIG.test(file) || VITE_CONFIG.test(file)),
    ),
    (file) => problemsIn(root, file, directories),
    { concurrency: READ_CONCURRENCY },
  );
  return Arr.flatten(found);
});
