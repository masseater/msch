import { baseName, parent } from "@r_masseater/path-kit";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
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
  stringsIn,
  workspaceDirectories,
} from "#/workspace/index.ts";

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
      Arr.filter((file) => isFallowConfig(file) || isViteConfig(file)),
    ),
    (file) => problemsIn(root, file, directories),
    { concurrency: READ_CONCURRENCY },
  );
  return Arr.flatten(found);
});
