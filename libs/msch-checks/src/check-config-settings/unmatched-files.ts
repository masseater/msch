import { LINTER_KEYS } from "@r_masseater/msch-vocabulary";
import {
  elementsOf,
  literalOf,
  nestedValues,
  propertyValue,
  stringsIn,
} from "@r_masseater/msch-workspace/workspace";
import { matcher } from "@r_masseater/quinvaro/glob";
import type { describeFinding } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import { problemIn } from "./config-file.ts";
import type { ConfigFile } from "./config-file.ts";

type Problem = Parameters<typeof describeFinding>[0];

/** @hime5 msch.unmatched-files.overrides-key */
const OVERRIDES_KEY = "overrides";

/** @hime5 msch.unmatched-files.linter-keys */
const LINTED_KEYS: readonly string[] = ["lint", ...LINTER_KEYS];

/** @hime5 msch.unmatched-files.negation */
const NEGATION = "!";

const overridesIn = (program: unknown): readonly unknown[] =>
  pipe(
    LINTED_KEYS,
    Arr.flatMap((key) => nestedValues([key, OVERRIDES_KEY])(program)),
  );

const patternsIn = (overrides: unknown): ReturnType<typeof stringsIn> =>
  pipe(
    elementsOf(overrides),
    Arr.flatMap((override) => Option.toArray(propertyValue("files")(override))),
    Arr.flatMap(elementsOf),
    Arr.filter((pattern) => Option.isSome(literalOf(pattern))),
    Arr.flatMap(stringsIn),
    Arr.filter(({ text }) => !Str.startsWith(NEGATION)(text)),
  );

const anyDepth = (pattern: string): string => {
  if (Str.includes("/")(pattern)) {
    return pattern;
  }
  return `**/${pattern}`;
};

/** @internal */
export const unmatchedFilesProblems =
  (listed: readonly string[]) =>
  (config: ConfigFile): readonly Problem[] => {
    const problemAt = problemIn("unmatched-files")(config);
    if (!config.isRoot) {
      return [];
    }
    return pipe(
      overridesIn(config.program),
      Arr.flatMap(patternsIn),
      Arr.filter(({ text }) => {
        const matches = matcher([anyDepth(text)]);
        return !pipe(listed, Arr.some(matches));
      }),
      Arr.map(({ text, start }) =>
        problemAt(
          start,
          `The files pattern "${text}" matches no file of this repository, so the rules of the override reach nothing through it. Correct the pattern, or remove it, and the override with it when no pattern is left.`,
        ),
      ),
    );
  };
