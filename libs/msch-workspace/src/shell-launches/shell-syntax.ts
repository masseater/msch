import { Array as Arr, Option, String as Str, pipe } from "effect";
import { parse } from "unbash";
import type { Command } from "unbash";

/** @hime5 msch.shell-syntax.start */
const START = 0;

/** @hime5 msch.shell-syntax.tail */
const TAIL = 1;

/** @hime5 msch.shell-syntax.step */
const STEP = 1;

/** @hime5 msch.shell-syntax.normalized-shell */
export interface NormalizedShell {
  readonly script: ReturnType<typeof parse>;
  readonly text: string;
  readonly toOriginalOffset: (lfOffset: number) => number;
}

/** @hime5 msch.shell-syntax.crlf-fold */
interface CrlfFold {
  readonly text: string;
  readonly lfNewlines: readonly number[];
}

const foldCrlf = (source: string): CrlfFold => {
  const parts = Str.split("\r\n")(source);
  const lfNewlines: number[] = [];
  let length = START;
  for (const part of Arr.dropRight(parts, TAIL)) {
    length += part.length;
    lfNewlines.push(length);
    length += STEP;
  }
  return { text: Arr.join(parts, "\n"), lfNewlines };
};

const normalizeCrlf = (
  source: string,
): { readonly text: string; readonly toOriginalOffset: (lfOffset: number) => number } => {
  if (!Str.includes("\r\n")(source)) {
    return { text: source, toOriginalOffset: (lfOffset) => lfOffset };
  }
  const { text, lfNewlines } = foldCrlf(source);
  return {
    text,
    toOriginalOffset: (lfOffset: number) =>
      lfOffset +
      pipe(
        lfNewlines,
        Arr.takeWhile((pos) => pos < lfOffset),
      ).length,
  };
};

export const parseNormalizedShell = (source: string): NormalizedShell => {
  const normalized = normalizeCrlf(source);
  return { ...normalized, script: parse(normalized.text) };
};

export const parseNormalizedShellSafely = (source: string): Option.Option<NormalizedShell> =>
  Option.liftThrowable(parseNormalizedShell)(source);

export const shellQuoteWord = (word: string): string =>
  `'${Str.replaceAll("'", String.raw`'\''`)(word)}'`;

export const stripTrailingShellComment = (split: string): string => {
  const trimmed = Str.trimEnd(split);
  const { commands } = parseNormalizedShell(trimmed).script;
  return Option.match(Arr.last(commands), {
    onNone: () => {
      if (Str.startsWith("#")(Str.trimStart(trimmed))) {
        return "";
      }
      return split;
    },
    onSome: (last) => {
      if (last.end < trimmed.length) {
        return Str.slice(START, last.end)(trimmed);
      }
      return split;
    },
  });
};

const wordOf = (part: Command["args"][number]): string => {
  if (part.type === "Word") {
    return part.value;
  }
  return part.text;
};

export const commandWordsOf = ({ prefix, name, args }: Command): readonly string[] => [
  ...pipe(
    prefix,
    Arr.filter((part) => part.type === "Assignment"),
    Arr.map(({ text }) => text),
  ),
  ...pipe(
    Option.toArray(Option.fromNullishOr(name)),
    Arr.map(({ value }) => value),
  ),
  ...pipe(args, Arr.map(wordOf)),
];
