import { checkSameValues } from "@r_masseater/msch-checks/check-workflows";
import { reportFindings } from "@r_masseater/node-repo/findings";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, pipe } from "effect";

import { foundOutcome } from "#/cli/outcome/index.ts";

import { checkActions } from "./check-actions.ts";
import { lookUp } from "./look-up.ts";

/** @hime5 msch.audit-checkouts.this-repository */
const THIS_REPOSITORY = ".";

/** @internal */
export const auditCheckouts = Effect.fn(function* auditCheckouts(given: readonly string[]) {
  const files = yield* RepositoryFiles;
  const checkouts = pipe(
    given,
    Arr.match({ onEmpty: () => [THIS_REPOSITORY], onNonEmpty: (named) => named }),
    Arr.map((checkout) => files.resolve(checkout)),
  );
  const looked = yield* Effect.forEach(checkouts, lookUp, { concurrency: 1 });
  const actions = yield* Effect.forEach(checkouts, checkActions, { concurrency: 1 });
  const repeated = yield* checkSameValues(checkouts);
  const outcome = yield* foundOutcome(files.resolve(THIS_REPOSITORY), [
    ...Arr.flatten(looked),
    ...Arr.flatten(actions),
    ...repeated,
  ]);
  return yield* reportFindings(outcome);
});
