import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { problemsInFiles } from "#/shared/lib/scanned-files.ts";
import { positionOf } from "#/shared/lib/text-position.ts";

/** @hime5 msch.hidden-unicode.hidden-characters Characters that render invisibly and can change what text means, such as bidirectional controls and tag characters, sparing joiners inside emoji. */
const HIDDEN =
  /[\u00AD\u180E\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]|(?<![\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F])\u200D|\u200D(?!\p{Extended_Pictographic})|[\u{E0000}-\u{E007F}]/gu;

/** @hime5 msch.hidden-unicode.binary-marker Marker of a binary file, which the check skips. */
const NUL = "\0";

/** @hime5 msch.hidden-unicode.start First position, used for the first code point of a match and as the fallback offset. */
const START = 0;

/** @hime5 msch.hidden-unicode.hex-radix Base code points are written in for the U+ notation. */
const HEX = 16;

/** @hime5 msch.hidden-unicode.code-point-width Digits a code point is padded to in the U+ notation. */
const CODE_POINT_WIDTH = 4;

/** @hime5 msch.hidden-unicode.rule Name findings of invisible characters are reported under. */
const RULE: RuleName = "hidden-unicode";

const hexOf = (character: string): string =>
  pipe(
    Str.codePointAt(START)(character),
    Option.getOrElse(() => START),
    (code) => code.toString(HEX),
    Str.toUpperCase,
    Str.padStart(CODE_POINT_WIDTH, "0"),
  );

const problemOf =
  (file: string, source: string) =>
  (found: RegExpMatchArray): Problem => {
    const hex = hexOf(found[START]);
    return {
      file,
      ...positionOf(source)(found.index ?? START),
      rule: RULE,
      message: `U+${hex} is invisible in editors and reviews and can change what the text means. Remove it, or write it as the escape \\u${hex}.`,
    };
  };

const problemsIn = (file: string, source: string): readonly Problem[] => {
  if (Str.includes(NUL)(source)) {
    return [];
  }
  return pipe(Arr.fromIterable(Str.matchAll(HIDDEN)(source)), Arr.map(problemOf(file, source)));
};

/** @internal */
export const checkHiddenUnicode = Effect.fn("checkHiddenUnicode")(function* checkHiddenUnicode(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const names = yield* files.listedFiles(root);
  return yield* problemsInFiles(root, names, ({ file, source }) => problemsIn(file, source));
});
