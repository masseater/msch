import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, pipe } from "effect";
import { Command } from "effect/cli";

import { lookupReport } from "#/shared/lib/lookup-report.ts";

import type { MetExit } from "./model/met-exits.ts";
import { upstreamExitsMet } from "./model/upstream-exits.ts";
import type { FileExit } from "./model/upstream-exits.ts";

interface MetRowType {
  readonly file: string;
  readonly line: number;
  readonly section: string;
  readonly key: string;
  readonly condition: string;
  readonly outcome: MetExit["outcome"];
}

/** @hime5 msch.exits-command.verdicts What to tell the reader for each lookup outcome of an exit condition. */
const VERDICTS: Readonly<Record<MetRowType["outcome"], string>> = {
  met: "is met. Remove the deviation and run verify.",
  unchecked: "could not be checked. Check it by hand or rerun where the lookup is reachable.",
};

const describeRow = (row: MetRowType): string =>
  `${row.file}:${String(row.line)} ${row.section} ${row.key}: the exit condition ${row.condition} ${VERDICTS[row.outcome]}`;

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

/** @hime5 msch.exits-command.command Reports the upstream deviations that can be removed now that their exit condition holds. @internal */
export const exitsCommand = Command.make("exits", {}, () =>
  lookupReport({
    rows: rowsIn,
    describe: describeRow,
  }),
).pipe(Command.withDescription("Reports upstream deviations whose exit condition is met"));
