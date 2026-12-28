import { lookupReport } from "@r_masseater/msch-workspace/lookup-report";
import { Effect } from "effect";
import { Command } from "effect/cli";

import type { UnresolvedReference } from "./unresolved-references.ts";

/** @hime5 msch.refs-command.verdicts */
const VERDICTS: Readonly<Record<UnresolvedReference["outcome"], string>> = {
  broken: "is stale:",
  unchecked: "could not be checked:",
};

const unresolvedIn = Effect.fn(function* unresolvedIn(root: string) {
  const { unresolvedReferences } = yield* Effect.promise(
    () => import("./unresolved-references.ts"),
  );
  return yield* unresolvedReferences(root);
});

const describeRow = (row: UnresolvedReference): string =>
  `${row.file}:${String(row.line)} ${row.reference} ${VERDICTS[row.outcome]} ${row.reason}`;

/**
 * @hime5 msch.refs-command.command
 * @internal
 */
export const refsCommand = Command.make("refs", {}, () =>
  lookupReport({
    rows: unresolvedIn,
    describe: describeRow,
  }),
).pipe(Command.withDescription("Reports github: and npm: reference links whose target is gone"));
