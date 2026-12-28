import { isDeepStrictEqual } from "node:util";

import { positionOf } from "@r_masseater/msch-workspace/text-position";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, Schema, String as Str, pipe } from "effect";

import { isTsconfig } from "./config-paths.ts";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.inherited-compiler-options.rule */
const RULE: RuleName = "inherited-compiler-option";

/** @hime5 msch.inherited-compiler-options.relative-prefix */
const RELATIVE = ".";

/** @hime5 msch.inherited-compiler-options.json-extension */
const JSON_EXTENSION = ".json";

/** @hime5 msch.inherited-compiler-options.section */
const SECTION = `"compilerOptions"`;

/** @hime5 msch.inherited-compiler-options.read-concurrency */
const READ_CONCURRENCY = 8;

/** @hime5 msch.inherited-compiler-options.compiler-options */
const CompilerOptions = Schema.Record(Schema.String, Schema.Unknown);

/** @hime5 msch.inherited-compiler-options.tsconfig */
const TsconfigJson = Schema.fromJsonString(
  Schema.Struct({
    extends: Schema.optionalKey(Schema.String),
    compilerOptions: Schema.optionalKey(CompilerOptions),
  }),
);

type Tsconfig = typeof TsconfigJson.Type;

/** @hime5 msch.inherited-compiler-options.options */
type Options = Readonly<Record<string, unknown>>;

const decodeTsconfig = Schema.decodeUnknownOption(TsconfigJson);

const readTsconfig = Effect.fn(function* readTsconfig(path: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(path);
  return pipe(text, Option.flatMap(decodeTsconfig));
});

const basePathOf = (directory: string, extended: string): Option.Option<string> =>
  pipe(
    Option.some(extended),
    Option.filter(Str.startsWith(RELATIVE)),
    Option.map((relative) => {
      if (Str.endsWith(JSON_EXTENSION)(relative)) {
        return `${directory}/${relative}`;
      }
      return `${directory}/${relative}${JSON_EXTENSION}`;
    }),
  );

const inheritedOf = (
  path: string,
  config: Tsconfig,
  seen: readonly string[],
): Effect.Effect<Options, never, RepositoryFiles> =>
  Effect.gen(function* inherited() {
    const files = yield* RepositoryFiles;
    const base = pipe(
      Option.fromUndefinedOr(config.extends),
      Option.flatMap((extended) => basePathOf(files.dirname(path), extended)),
      Option.map((found) => files.resolve(found)),
      Option.filter((found) => !Arr.contains(seen, found)),
    );
    if (Option.isNone(base)) {
      return {};
    }
    const parent = yield* readTsconfig(base.value);
    if (Option.isNone(parent)) {
      return {};
    }
    const above = yield* inheritedOf(base.value, parent.value, [...seen, path]);
    return { ...above, ...parent.value.compilerOptions };
  });

const keyOffset = (text: string, key: string): number =>
  pipe(
    Str.indexOf(SECTION)(text),
    Option.flatMap((section) =>
      pipe(
        Str.indexOf(`"${key}"`)(Str.slice(section)(text)),
        Option.map((index) => index + section),
      ),
    ),
    Option.getOrElse(() => Str.length(SECTION)),
  );

const problemsIn = Effect.fn(function* problemsIn(root: string, file: string) {
  const files = yield* RepositoryFiles;
  const path = files.join(root, file);
  const text = yield* files.readFile(path);
  const config = pipe(text, Option.flatMap(decodeTsconfig));
  if (Option.isNone(text) || Option.isNone(config)) {
    return [];
  }
  const inherited = yield* inheritedOf(path, config.value, []);
  return pipe(
    Rec.toEntries(config.value.compilerOptions ?? {}),
    Arr.filter(
      ([key, value]) => Rec.has(inherited, key) && isDeepStrictEqual(inherited[key], value),
    ),
    Arr.map(([key]): Problem => ({
      file: path,
      ...positionOf(text.value)(keyOffset(text.value, key)),
      rule: RULE,
      message: `compilerOptions.${key} repeats the value that ${config.value.extends ?? ""} already gives. Remove it.`,
    })),
  );
});

/** @internal */
export const checkInheritedCompilerOptions = Effect.fn(function* checkInheritedCompilerOptions(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const found = yield* Effect.forEach(
    pipe(listed, Arr.filter(isTsconfig)),
    (file) => problemsIn(root, file),
    { concurrency: READ_CONCURRENCY },
  );
  return Arr.flatten(found);
});
