import { lookupReport } from "@r_masseater/msch-workspace/lookup-report";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, pipe } from "effect";
import { Command } from "effect/cli";

import type { MetExit } from "./met-exits.ts";
import type { FileExit } from "./upstream-exits.ts";

/** @hime5 msch.exits-command.met-row-type */
interface MetRowType {
  readonly file: string;
  readonly line: number;
  readonly section: string;
  readonly key: string;
  readonly condition: string;
  readonly outcome: MetExit["outcome"];
}

/** @hime5 msch.exits-command.verdicts */
const VERDICTS: Readonly<Record<MetRowType["outcome"], string>> = {
  met: "is met. Remove the deviation and run verify.",
  unchecked: "could not be checked. Check it by hand or rerun where the lookup is reachable.",
};

const describeRow = (row: MetRowType): string =>
  `${row.file}:${String(row.line)} ${row.section} ${row.key}: the exit condition ${row.condition} ${VERDICTS[row.outcome]}`;

const rowsIn = Effect.fn(function* rowsIn(root: string) {
  const files = yield* RepositoryFiles;
  const { upstreamExitsMet } = yield* Effect.promise(() => import("./upstream-exits.ts"));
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
 * @hime5 msch.exits-command.command
 * @internal
 */
export const exitsCommand = Command.make("exits", {}, () =>
  lookupReport({
    rows: rowsIn,
    describe: describeRow,
  }),
).pipe(Command.withDescription("Reports upstream deviations whose exit condition is met"));
