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

/** @hime5 msch.fallow-entries.rule Rule name under which a fallow entry that lists files one by one is reported. */
const RULE: RuleName = "listed-entry";

/** @hime5 msch.fallow-entries.entry-keys Config properties through which fallow is told where a project starts, which are the places searched for hand-listed files. */
const ENTRY_KEYS = ["entry", "entryPoints", "supportEntry"];

/** @hime5 msch.fallow-entries.fallow-config Matches the paths of fallow's own config and plugin files, whose entries are checked. */
const FALLOW_CONFIG =
  /(?:^|\/)(?:\.fallowrc\.jsonc?|fallow-plugin-[^/]+\.jsonc?|\.fallow\/plugins\/[^/]+\.jsonc?)$/u;

/** @hime5 msch.fallow-entries.vite-config Matches the paths of vite.config files, whose fallow section may also declare entries. */
const VITE_CONFIG = /(?:^|\/)vite\.config\.[cm]?ts$/u;

/** @hime5 msch.fallow-entries.fallow-section Key of the vite.config section that holds fallow settings. */
const FALLOW_SECTION = "fallow";

/** @hime5 msch.fallow-entries.no-offset Shift applied to positions of a vite.config, which is parsed as written. */
const NO_OFFSET = 0;

/** @hime5 msch.fallow-entries.wildcard Glob characters that mark an entry as a pattern rather than one named file. */
const WILDCARD = /[*?{[]/u;

/** @hime5 msch.fallow-entries.separator Path separator used to tell whether an entry points into a directory. */
const SEPARATOR = "/";

/** @hime5 msch.fallow-entries.wrap-offset Shift caused by the parenthesis a JSON config is wrapped in so it parses as an expression. */
const WRAP_OFFSET = 1;

/** @hime5 msch.fallow-entries.read-concurrency How many config files are read and parsed at once. */
const READ_CONCURRENCY = 8;

const decodeKey = Schema.decodeUnknownOption(KeySchema);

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
    (Str.includes(SEPARATOR)(text) && !WILDCARD.test(text));

interface Source {
  readonly code: string;
  readonly offset: number;
  readonly sections: (program: unknown) => readonly unknown[];
}

const sourceOf = (file: string, text: string): Source => {
  if (VITE_CONFIG.test(file)) {
    return { code: text, offset: NO_OFFSET, sections: keyValues(FALLOW_SECTION) };
  }
  return { code: `(${text})`, offset: WRAP_OFFSET, sections: (program) => [program] };
};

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

/** @internal */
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
