import { Command } from "effect/cli";

import { unresolvedReferences } from "#/features/check-references/index.ts";
import type { UnresolvedReference } from "#/features/check-references/index.ts";

import { lookupReport } from "./lookup-report.ts";

const VERDICTS: Readonly<Record<UnresolvedReference["outcome"], string>> = {
  broken: "is stale:",
  unchecked: "could not be checked:",
};

const describeRow = (row: UnresolvedReference): string =>
  `${row.file}:${String(row.line)} ${row.reference} ${VERDICTS[row.outcome]} ${row.reason}`;

/** @internal */
export const refsCommand = Command.make("refs", {}, () =>
  lookupReport({
    rows: unresolvedReferences,
    describe: describeRow,
  }),
).pipe(Command.withDescription("Reports github: and npm: reference links whose target is gone"));
