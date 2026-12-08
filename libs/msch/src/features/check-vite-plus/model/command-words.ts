import { Array as Arr, String as Str, pipe } from "effect";

/**
 * Matches a backslash at the end of a line, which continues a shell command onto the next line.
 * @hime5 msch.command-words.continuation
 */
const CONTINUATION = /\\\n/gu;

/**
 * Matches quoted shell strings and GitHub expressions, which are blanked so their contents never
 * read as commands.
 * @hime5 msch.command-words.quoted
 */
const QUOTED = /\$\{\{.*?\}\}|"(?:[^"\\]|\\.)*"|'[^']*'/gu;

/**
 * Matches the shell operators and line breaks that end one simple command and start another.
 * @hime5 msch.command-words.separator
 */
const SEPARATOR = /&&|\|\||[;|\n`]|\$\(/u;

/**
 * Whitespace that splits a shell command into its words.
 * @hime5 msch.command-words.blank
 */
const BLANK = /\s+/u;

/**
 * Matches an environment variable assignment written before a command, which is skipped to reach
 * the program name.
 * @hime5 msch.command-words.assignment
 */
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/u;

/**
 * Empty quoted string that stands in for each quoted part of a script.
 * @hime5 msch.command-words.quote
 */
const QUOTE = '""';

/** The words of one shell command, program name first, never empty. */
export type CommandWords = Arr.NonEmptyReadonlyArray<string>;

/** Splits one command segment into words, dropping the leading variable assignments. */
const wordsOf = (segment: string): readonly string[] =>
  pipe(
    Str.split(Str.trim(segment), BLANK),
    Arr.filter(Str.isNonEmpty),
    Arr.dropWhile((word) => ASSIGNMENT.test(word)),
  );

/** Splits a shell script into its simple commands so checks can see which program each one runs. */
export const simpleCommands = (text: string): readonly CommandWords[] =>
  pipe(
    text,
    Str.replaceAll(CONTINUATION, " "),
    Str.replaceAll(QUOTED, QUOTE),
    Str.split(SEPARATOR),
    Arr.map(wordsOf),
    Arr.filter(Arr.isReadonlyArrayNonEmpty),
  );
