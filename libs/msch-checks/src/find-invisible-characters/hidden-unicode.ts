import { problemsInFiles } from "@r_masseater/msch-workspace/scanned-files";
import { positionOf } from "@r_masseater/msch-workspace/text-position";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.hidden-unicode.hidden-characters */
const HIDDEN =
  /[\u00AD\u180E\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]|(?<![\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F])\u200D|\u200D(?!\p{Extended_Pictographic})|[\u{E0000}-\u{E007F}]/gu;

/** @hime5 msch.hidden-unicode.binary-marker */
const NUL = "\0";

/** @hime5 msch.hidden-unicode.start */
const START = 0;

/** @hime5 msch.hidden-unicode.code-point-radix */
const CODE_POINT_RADIX = 16;

/** @hime5 msch.hidden-unicode.short-escape-width */
const SHORT_ESCAPE_WIDTH = 4;

/** @hime5 msch.hidden-unicode.rule */
const RULE: RuleName = "hidden-unicode";

const hexOf = (character: string): string =>
  pipe(
    Str.codePointAt(START)(character),
    Option.getOrElse(() => START),
    (code) => code.toString(CODE_POINT_RADIX),
    Str.toUpperCase,
    Str.padStart(SHORT_ESCAPE_WIDTH, "0"),
  );

const escapeOf = (hex: string): string => {
  if (hex.length > SHORT_ESCAPE_WIDTH) {
    return `\\u{${hex}}`;
  }
  return `\\u${hex}`;
};

const problemOf =
  (file: string, source: string) =>
  (found: RegExpMatchArray): Problem => {
    const hex = hexOf(found[START]);
    return {
      file,
      ...positionOf(source)(found.index ?? START),
      rule: RULE,
      message: `U+${hex} is invisible in editors and reviews and can change what the text means. Remove it, or write it as the escape ${escapeOf(hex)}.`,
    };
  };

const problemsIn = (file: string, source: string): readonly Problem[] => {
  if (Str.includes(NUL)(source)) {
    return [];
  }
  return pipe(Arr.fromIterable(Str.matchAll(HIDDEN)(source)), Arr.map(problemOf(file, source)));
};

/** @internal */
export const checkHiddenUnicode = Effect.fn(function* checkHiddenUnicode(root: string) {
  const files = yield* RepositoryFiles;
  const names = yield* files.listedFiles(root);
  return yield* problemsInFiles(root, names, ({ file, source }) => problemsIn(file, source));
});
