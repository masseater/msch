import { Array as Arr, String as Str, pipe } from "effect";

/** @hime5 msch.command-words.continuation Matches a backslash at the end of a line, which continues a shell command onto the next line. */
const CONTINUATION = /\\\n/gu;

/** @hime5 msch.command-words.quoted Matches quoted shell strings and GitHub expressions, which are blanked so their contents never read as commands. */
const QUOTED = /\$\{\{.*?\}\}|"(?:[^"\\]|\\.)*"|'[^']*'/gu;

/** @hime5 msch.command-words.separator Matches the shell operators and line breaks that end one simple command and start another. */
const SEPARATOR = /&&|\|\||[;|\n`]|\$\(/u;

/** @hime5 msch.command-words.blank Whitespace that splits a shell command into its words. */
const BLANK = /\s+/u;

/** @hime5 msch.command-words.assignment Matches an environment variable assignment written before a command, which is skipped to reach the program name. */
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/u;

/** @hime5 msch.command-words.quote Empty quoted string that stands in for each quoted part of a script. */
const QUOTE = '""';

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
