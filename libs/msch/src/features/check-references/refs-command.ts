import { Command } from "effect/cli";

import { lookupReport } from "#/shared/lib/lookup-report.ts";

import { unresolvedReferences } from "./model/unresolved-references.ts";
import type { UnresolvedReference } from "./model/unresolved-references.ts";

/**
 * Wording of each kind of unresolved reference in the report.
 * @hime5 msch.refs-command.verdicts
 */
const VERDICTS: Readonly<Record<UnresolvedReference["outcome"], string>> = {
  broken: "is stale:",
  unchecked: "could not be checked:",
};

/** Formats an unresolved reference as a report line with its place and reason. */
const describeRow = (row: UnresolvedReference): string =>
  `${row.file}:${String(row.line)} ${row.reference} ${VERDICTS[row.outcome]} ${row.reason}`;

/**
 * CLI command that reports github: and npm: reference links whose target is gone.
 * @internal
 * @hime5 msch.refs-command.command
 */
export const refsCommand = Command.make("refs", {}, () =>
  lookupReport({
    rows: unresolvedReferences,
    describe: describeRow,
  }),
).pipe(Command.withDescription("Reports github: and npm: reference links whose target is gone"));
