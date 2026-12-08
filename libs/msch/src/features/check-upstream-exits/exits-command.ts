import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, pipe } from "effect";
import { Command } from "effect/cli";

import { lookupReport } from "#/shared/lib/lookup-report.ts";

import type { MetExit } from "./model/met-exits.ts";
import { upstreamExitsMet } from "./model/upstream-exits.ts";
import type { FileExit } from "./model/upstream-exits.ts";

/** One upstream deviation whose exit condition was looked up, with where it is written. */
interface MetRowType {
  readonly file: string;
  readonly line: number;
  readonly section: string;
  readonly key: string;
  readonly condition: string;
  readonly outcome: MetExit["outcome"];
}

/**
 * What to tell the reader for each lookup outcome of an exit condition.
 * @hime5 msch.exits-command.verdicts
 */
const VERDICTS: Readonly<Record<MetRowType["outcome"], string>> = {
  met: "is met. Remove the deviation and run verify.",
  unchecked: "could not be checked. Check it by hand or rerun where the lookup is reachable.",
};

/** Writes the report line of one deviation and the action its outcome calls for. */
const describeRow = (row: MetRowType): string =>
  `${row.file}:${String(row.line)} ${row.section} ${row.key}: the exit condition ${row.condition} ${VERDICTS[row.outcome]}`;

/**
 * Looks up the exit conditions of the deviations in a repository and lists them with paths relative
 * to the root.
 */
const rowsIn = Effect.fn("rowsIn")(function* rowsIn(root: string) {
  const files = yield* RepositoryFiles;
  const met = yield* upstreamExitsMet(root);
  return pipe(
    met,
    Arr.map(({ file, met: { entry, condition, outcome } }: FileExit): MetRowType => ({
      file: files.relative(root, file),
      line: entry.line,
      section: entry.section,
      key: entry.key,
      condition,
      outcome,
    })),
  );
});

/**
 * Reports the upstream deviations that can be removed now that their exit condition holds.
 * @internal
 * @hime5 msch.exits-command.command
 */
export const exitsCommand = Command.make("exits", {}, () =>
  lookupReport({
    rows: rowsIn,
    describe: describeRow,
  }),
).pipe(Command.withDescription("Reports upstream deviations whose exit condition is met"));
