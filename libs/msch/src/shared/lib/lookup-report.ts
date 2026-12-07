import { Array as Arr, Effect, Order, pipe } from "effect";
import type { Stdio } from "effect";

import { RepositoryFiles } from "#/shared/lib/repository-files.ts";

import { ProblemsFound, writeStdout } from "./output.ts";

const NONE_FOUND = 0;
const LINE_BREAK = "\n";

const byPlace = Order.Struct({ file: Order.String, line: Order.Number });

/** @internal */
export interface Place {
  readonly file: string;
  readonly line: number;
}

/** @internal */
export interface LookupReport<Row extends Place, Failure, Requirements> {
  readonly rows: (root: string) => Effect.Effect<readonly Row[], Failure, Requirements>;
  readonly describe: (row: Row) => string;
}

const textOf =
  <Row extends Place>(describe: (row: Row) => string) =>
  (rows: readonly Row[]): string =>
    pipe(
      rows,
      Arr.map((found) => `${describe(found)}${LINE_BREAK}`),
      Arr.join(""),
    );

/** @internal */
export const lookupReport = <Row extends Place, Failure, Requirements>({
  rows,
  describe,
}: LookupReport<Row, Failure, Requirements>): Effect.Effect<
  number,
  Failure | ProblemsFound,
  Requirements | RepositoryFiles | Stdio.Stdio
> =>
  Effect.gen(function* report() {
    const files = yield* RepositoryFiles;
    const found = yield* rows(files.resolve("."));
    yield* writeStdout(textOf(describe)(Arr.sort(found, byPlace)));
    if (found.length > NONE_FOUND) {
      return yield* ProblemsFound.make({ count: found.length });
    }
    return NONE_FOUND;
  });
