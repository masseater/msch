import { isDeepStrictEqual } from "node:util";

import { positionOf } from "@r_masseater/msch-workspace/text-position";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, String as Str, pipe } from "effect";

import { isTsconfig } from "./config-paths.ts";
import { basesOf, decodeTsconfig, inheritedFrom } from "./tsconfig-extends.ts";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.inherited-compiler-options.rule */
const RULE: RuleName = "inherited-compiler-option";

/** @hime5 msch.inherited-compiler-options.section */
const SECTION = `"compilerOptions"`;

/** @hime5 msch.inherited-compiler-options.read-concurrency */
const READ_CONCURRENCY = 8;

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
  const { options } = yield* inheritedFrom(path, config.value);
  const bases = Arr.join(basesOf(config.value), ", ");
  return pipe(
    Rec.toEntries(config.value.compilerOptions ?? {}),
    Arr.filter(([key, value]) => Rec.has(options, key) && isDeepStrictEqual(options[key], value)),
    Arr.map(([key]): Problem => ({
      file: path,
      ...positionOf(text.value)(keyOffset(text.value, key)),
      rule: RULE,
      message: `compilerOptions.${key} repeats the value that ${bases} already gives. Remove it.`,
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
