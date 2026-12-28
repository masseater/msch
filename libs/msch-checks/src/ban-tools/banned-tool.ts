import {
  isScannedText,
  listedFiles,
  presentFiles,
  scanTextWith,
} from "@r_masseater/msch-workspace/scanned-files";
import type { launchesIn } from "@r_masseater/msch-workspace/shell-launches";
import { positionOf } from "@r_masseater/msch-workspace/text-position";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, pipe } from "effect";

import { bannedCommandsIn } from "./banned-sources.ts";
import type { BannedMatcher } from "./banned-sources.ts";

export type Launch = ReturnType<typeof launchesIn>[number];

type Listed = Parameters<typeof scanTextWith>[0][number];
type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.banned-tool.first-line */
const FIRST_LINE = 1;

/** @hime5 msch.banned-tool.first-column */
const FIRST_COLUMN = 1;

/** @hime5 msch.ban-tools.definition */
export interface BannedTool extends BannedMatcher {
  readonly fileRule: RuleName;
  readonly commandRule: RuleName;
  readonly isFile: (entry: Listed) => boolean;
  readonly fileMessage: (entry: Listed) => string;
  readonly commandMessage: (command: string) => string;
}

export const shownLaunch = ({ program, args }: Launch): string => Arr.join([program, ...args], " ");

const fileProblem =
  (tool: BannedTool) =>
  (entry: Listed): Problem => ({
    file: entry.file,
    line: FIRST_LINE,
    column: FIRST_COLUMN,
    rule: tool.fileRule,
    message: tool.fileMessage(entry),
  });

const commandProblems =
  (tool: BannedTool) =>
  (entry: Listed, source: string): Effect.Effect<readonly Problem[]> =>
    bannedCommandsIn(entry, source, tool).pipe(
      Effect.map(
        Arr.map(({ index, command }): Problem => ({
          file: entry.file,
          ...positionOf(source)(index),
          rule: tool.commandRule,
          message: tool.commandMessage(command),
        })),
      ),
    );

/** @internal */
export const checkBannedTool = Effect.fn(function* checkBannedTool(root: string, tool: BannedTool) {
  const listed = yield* listedFiles(root);
  const isScanned = (entry: Listed): boolean => !tool.isFile(entry) && isScannedText(entry);
  const scanned = yield* scanTextWith(pipe(listed, Arr.filter(isScanned)), commandProblems(tool));
  const present = yield* presentFiles(pipe(listed, Arr.filter(tool.isFile)));
  return [...pipe(present, Arr.map(fileProblem(tool))), ...scanned];
});
