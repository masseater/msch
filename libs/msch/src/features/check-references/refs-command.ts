import { Command } from "effect/cli";

import { lookupReport } from "#/shared/lib/lookup-report.ts";

import { unresolvedReferences } from "./model/unresolved-references.ts";
import type { UnresolvedReference } from "./model/unresolved-references.ts";

/** @hime5 msch.refs-command.verdicts Wording of each kind of unresolved reference in the report. */
const VERDICTS: Readonly<Record<UnresolvedReference["outcome"], string>> = {
  broken: "is stale:",
  unchecked: "could not be checked:",
};

const describeRow = (row: UnresolvedReference): string =>
  `${row.file}:${String(row.line)} ${row.reference} ${VERDICTS[row.outcome]} ${row.reason}`;

/** @hime5 msch.refs-command.command CLI command that reports github: and npm: reference links whose target is gone. @internal */
export const refsCommand = Command.make("refs", {}, () =>
  lookupReport({
    rows: unresolvedReferences,
    describe: describeRow,
  }),
).pipe(Command.withDescription("Reports github: and npm: reference links whose target is gone"));
