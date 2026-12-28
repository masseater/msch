import { diff, inspect } from "node:util";

import { Array as Arr, Match, String as Str, pipe } from "effect";

/** @hime5 msch.differing-lines.only-actual */
const ONLY_ACTUAL = 1;

/** @hime5 msch.differing-lines.same */
const SAME = 0;

const marked = ([operation, line]: readonly [number, string]): string =>
  Match.value(operation).pipe(
    Match.when(ONLY_ACTUAL, () => `+ ${line}`),
    Match.orElse(() => `- ${line}`),
  );

/** @internal */
export const differingLines = (actual: string, expected: string): readonly string[] =>
  pipe(
    diff(Str.split("\n")(actual), Str.split("\n")(expected)),
    Arr.filter(([operation]) => operation !== SAME),
    Arr.map(marked),
  );

/** @internal */
export const shownValue = (value: unknown): string =>
  inspect(value, { depth: Infinity, sorted: true, compact: false, breakLength: Infinity });

/** @internal */
export const withDifferingLines = (message: string, actual: string, expected: string): string =>
  pipe(
    differingLines(actual, expected),
    Arr.match({
      onEmpty: () => message,
      onNonEmpty: (lines) =>
        `${message} The lines that differ, + for what the repository has and - for what msch expects:\n${Arr.join(lines, "\n")}`,
    }),
  );
