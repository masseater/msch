import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, String as Str, pipe } from "effect";

import {
  isScannedText,
  isToolVersions,
  listedFiles,
  presentFiles,
  scanText,
} from "#/shared/lib/scanned-files.ts";
import type { Listed } from "#/shared/lib/scanned-files.ts";
import { positionOf } from "#/shared/lib/text-position.ts";

/**
 * Extensions of program code in which a banned tool is found only when spawned as a process.
 * @hime5 msch.banned-tool.program-source
 */
const PROGRAM_SOURCE = /\.(?:[cm]?[jt]sx?|rs|cs|go)$/u;

/**
 * Tool config files, which are scanned like commands rather than as program code.
 * @hime5 msch.banned-tool.config-source
 */
const CONFIG_SOURCE = /(?:^|\/)[^/]*\.config\.[cm]?[jt]s$/u;

/**
 * Tells whether a file is program code, excluding config files, so only spawn calls in it are
 * flagged.
 */
export const isProgramSource = ({ name }: Listed): boolean =>
  PROGRAM_SOURCE.test(name) && !CONFIG_SOURCE.test(name);

/**
 * Regular expressions that find a banned tool in program code, in command text and in tool version
 * files.
 */
export interface PatternSets {
  readonly spawn: readonly RegExp[];
  readonly command: readonly RegExp[];
  readonly toolVersions?: readonly RegExp[];
}

/**
 * Picks which patterns to scan a file with according to whether it is program code, a tool version
 * file or other text.
 */
export const patternsBy =
  ({ spawn, command, toolVersions = [] }: PatternSets) =>
  (entry: Listed): readonly RegExp[] => {
    if (isProgramSource(entry)) {
      return spawn;
    }
    if (isToolVersions(entry)) {
      return [...command, ...toolVersions];
    }
    return command;
  };

/**
 * Matches a program started from code, such as through spawn, exec, ChildProcess.make, Command::new
 * or a shell template.
 */
export const spawnPattern = (program: string): RegExp =>
  new RegExp(
    String.raw`(?:\bcommand["']?\s*[:=]\s*|(?:\bspawn\w*|\bexec\w*|\bexeca|Command::new|ChildProcess\.make)\(\s*|\$\(\s*|\$\s*(?=\x60))["'\x60](?:${program})(?=["'\x60\s])`,
    "gu",
  );

/**
 * Line a finding about a whole file points at.
 * @hime5 msch.banned-tool.first-line
 */
const FIRST_LINE = 1;

/**
 * Column a finding about a whole file points at.
 * @hime5 msch.banned-tool.first-column
 */
const FIRST_COLUMN = 1;

/**
 * Index of the full matched text in a regular expression match, and the offset used when a match
 * has no index.
 * @hime5 msch.banned-tool.whole-match
 */
const WHOLE_MATCH = 0;

/**
 * How one forbidden tool is recognized: the rules it reports under, the files that belong to it,
 * the patterns that find its commands and the messages.
 */
export interface BannedTool {
  readonly fileRule: RuleName;
  readonly commandRule: RuleName;
  readonly isFile: (entry: Listed) => boolean;
  readonly patternsFor: (entry: Listed) => readonly RegExp[];
  readonly fileMessage: (entry: Listed) => string;
  readonly commandMessage: (command: string) => string;
}

/** Reports a file that exists only for a banned tool. */
const fileProblem =
  (tool: BannedTool) =>
  (entry: Listed): Problem => ({
    file: entry.file,
    line: FIRST_LINE,
    column: FIRST_COLUMN,
    rule: tool.fileRule,
    message: tool.fileMessage(entry),
  });

/** Reports one place where a banned tool is invoked, at the position of the match. */
const commandProblem =
  (tool: BannedTool, entry: Listed, source: string) =>
  (found: RegExpMatchArray): Problem => ({
    file: entry.file,
    ...positionOf(source)(found.index ?? WHOLE_MATCH),
    rule: tool.commandRule,
    message: tool.commandMessage(Str.trim(found[WHOLE_MATCH])),
  });

/** Finds every invocation of a banned tool in the text of one file. */
const commandProblems =
  (tool: BannedTool) =>
  (entry: Listed, source: string): readonly Problem[] =>
    pipe(
      tool.patternsFor(entry),
      Arr.flatMap((pattern) => Arr.fromIterable(Str.matchAll(pattern)(source))),
      Arr.map(commandProblem(tool, entry, source)),
    );

/**
 * Scans the repository for files that belong to a banned tool and for commands that run it.
 * @internal
 */
export const checkBannedTool = Effect.fn("checkBannedTool")(function* checkBannedTool(
  root: string,
  tool: BannedTool,
) {
  const listed = yield* listedFiles(root);
  const isScanned = (entry: Listed): boolean => !tool.isFile(entry) && isScannedText(entry);
  const scanned = yield* scanText(pipe(listed, Arr.filter(isScanned)), commandProblems(tool));
  const present = yield* presentFiles(pipe(listed, Arr.filter(tool.isFile)));
  return [...pipe(present, Arr.map(fileProblem(tool))), ...scanned];
});
