import {
  isScannedText,
  isToolVersions,
  listedFiles,
  presentFiles,
  scanText,
} from "@r_masseater/msch-workspace/scanned-files";
import { positionOf } from "@r_masseater/msch-workspace/text-position";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, String as Str, pipe } from "effect";
import { extname } from "pathe";

import { isConfigSource } from "#/check-placement/index.ts";

type Listed = Parameters<typeof scanText>[0][number];

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.banned-tool.program-extensions */
const PROGRAM_EXTENSIONS = new Set([
  ".js",
  ".jsx",
  ".mjs",
  ".mjsx",
  ".cjs",
  ".cjsx",
  ".ts",
  ".tsx",
  ".mts",
  ".mtsx",
  ".cts",
  ".ctsx",
  ".rs",
  ".cs",
  ".go",
]);

export const isProgramSource = ({ name }: Listed): boolean =>
  PROGRAM_EXTENSIONS.has(extname(name)) && !isConfigSource(name);

/** @hime5 msch.banned-tool.pattern-sets */
export interface PatternSets {
  readonly spawn: readonly RegExp[];
  readonly command: readonly RegExp[];
  readonly toolVersions?: readonly RegExp[];
}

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

export const spawnPattern = (program: string): RegExp =>
  new RegExp(
    String.raw`(?:\bcommand["']?\s*[:=]\s*|(?:\bspawn\w*|\bexec\w*|\bexeca|Command::new|ChildProcess\.make)\(\s*|\$\(\s*|\$\s*(?=\x60))["'\x60](?:${program})(?=["'\x60\s])`,
    "gu",
  );

/** @hime5 msch.banned-tool.first-line */
const FIRST_LINE = 1;

/** @hime5 msch.banned-tool.first-column */
const FIRST_COLUMN = 1;

/** @hime5 msch.banned-tool.whole-match */
const WHOLE_MATCH = 0;

/** @hime5 msch-checks.ban-tools.definition */
export interface BannedTool {
  readonly fileRule: RuleName;
  readonly commandRule: RuleName;
  readonly isFile: (entry: Listed) => boolean;
  readonly patternsFor: (entry: Listed) => readonly RegExp[];
  readonly fileMessage: (entry: Listed) => string;
  readonly commandMessage: (command: string) => string;
}

const fileProblem =
  (tool: BannedTool) =>
  (entry: Listed): Problem => ({
    file: entry.file,
    line: FIRST_LINE,
    column: FIRST_COLUMN,
    rule: tool.fileRule,
    message: tool.fileMessage(entry),
  });

const commandProblem =
  (tool: BannedTool, entry: Listed, source: string) =>
  (found: RegExpMatchArray): Problem => ({
    file: entry.file,
    ...positionOf(source)(found.index ?? WHOLE_MATCH),
    rule: tool.commandRule,
    message: tool.commandMessage(Str.trim(found[WHOLE_MATCH])),
  });

const commandProblems =
  (tool: BannedTool) =>
  (entry: Listed, source: string): readonly Problem[] =>
    pipe(
      tool.patternsFor(entry),
      Arr.flatMap((pattern) => Arr.fromIterable(Str.matchAll(pattern)(source))),
      Arr.map(commandProblem(tool, entry, source)),
    );

/** @internal */
export const checkBannedTool = Effect.fn(function* checkBannedTool(root: string, tool: BannedTool) {
  const listed = yield* listedFiles(root);
  const isScanned = (entry: Listed): boolean => !tool.isFile(entry) && isScannedText(entry);
  const scanned = yield* scanText(pipe(listed, Arr.filter(isScanned)), commandProblems(tool));
  const present = yield* presentFiles(pipe(listed, Arr.filter(tool.isFile)));
  return [...pipe(present, Arr.map(fileProblem(tool))), ...scanned];
});
