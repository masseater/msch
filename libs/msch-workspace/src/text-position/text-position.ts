import { problemAtPosition } from "@r_masseater/repo-kit/problem";
import type { describeFinding } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Option, Predicate, String as Str, pipe } from "effect";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.text-position.start */
const START = 0;

/** @hime5 msch.text-position.first-column */
const FIRST_COLUMN = 1;

export const positionOf =
  (source: string) =>
  (index: number): Pick<Problem, "line" | "column"> => {
    const before = pipe(source, Str.slice(START, index), Str.split("\n"));
    return {
      line: before.length,
      column: pipe(
        Arr.last(before),
        Option.match({ onNone: () => FIRST_COLUMN, onSome: (last) => last.length + FIRST_COLUMN }),
      ),
    };
  };

export const problemAtIndex =
  (rule: RuleName) =>
  (file: string, source: string) =>
  (index: number, message: string): Problem =>
    problemAtPosition(rule)(file, positionOf(source)(index), message);

export const charAtOrEmpty = (text: string, index: number): string =>
  Option.getOrElse(Str.charAt(index)(text), () => "");

export const indexFrom = (text: string, needle: string, from: number): Option.Option<number> =>
  pipe(
    Str.slice(from)(text),
    Str.indexOf(needle),
    Option.map((offset) => from + offset),
  );

export const indexOrStart = (text: string, needle: string): number =>
  Option.getOrElse(Str.indexOf(needle)(text), () => START);

export const isIdentChar = (char: string): boolean =>
  (char >= "a" && char <= "z") ||
  (char >= "A" && char <= "Z") ||
  (char >= "0" && char <= "9") ||
  char === "_";

export const startOffsetOf = (node: Readonly<Record<string, unknown>>): number => {
  const { position } = node;
  if (typeof position !== "object" || position === null || !("start" in position)) {
    return START;
  }
  const { start } = position;
  if (typeof start !== "object" || start === null || !("offset" in start)) {
    return START;
  }
  if (Predicate.isNumber(start.offset)) {
    return start.offset;
  }
  return START;
};

/** @hime5 msch.text-position.shebang */
const SHEBANG = "#!";

/** @hime5 msch.text-position.whitespace */
const WHITESPACE = /\s+/u;

export const shebangTokens = (source: string): Option.Option<readonly string[]> => {
  if (!Str.startsWith(SHEBANG)(source)) {
    return Option.none();
  }
  const firstLine = Arr.headNonEmpty(Str.split("\n")(source));
  return Option.some(pipe(Str.slice(SHEBANG.length)(firstLine), Str.trim, Str.split(WHITESPACE)));
};
