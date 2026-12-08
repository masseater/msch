import { Array as Arr, String as Str, pipe } from "effect";

/** @hime5 msch.command-words.continuation */
const CONTINUATION = /\\\n/gu;

/** @hime5 msch.command-words.quoted */
const QUOTED = /\$\{\{.*?\}\}|"(?:[^"\\]|\\.)*"|'[^']*'/gu;

/** @hime5 msch.command-words.separator */
const SEPARATOR = /&&|\|\||[;|\n`]|\$\(/u;

/** @hime5 msch.command-words.blank */
const BLANK = /\s+/u;

/** @hime5 msch.command-words.assignment */
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/u;

/** @hime5 msch.command-words.quote */
const QUOTE = '""';

/** @hime5 msch.command-words.command-words */
export type CommandWords = Arr.NonEmptyReadonlyArray<string>;

const wordsOf = (segment: string): readonly string[] =>
  pipe(
    Str.split(Str.trim(segment), BLANK),
    Arr.filter(Str.isNonEmpty),
    Arr.dropWhile((word) => ASSIGNMENT.test(word)),
  );

export const simpleCommands = (text: string): readonly CommandWords[] =>
  pipe(
    text,
    Str.replaceAll(CONTINUATION, " "),
    Str.replaceAll(QUOTED, QUOTE),
    Str.split(SEPARATOR),
    Arr.map(wordsOf),
    Arr.filter(Arr.isReadonlyArrayNonEmpty),
  );
