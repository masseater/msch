import { run } from "@r_masseater/node-repo/process";
import { Config, Effect, Option, Schema, String as Str, pipe } from "effect";

import { ExistenceCheckFailed, ghApiLookup, repositoryOf } from "./existence.ts";

/** @hime5 msch.verified.workflow */
const WORKFLOW = "verify.yml";

/** @hime5 msch.verified.verdict-query */
const VERDICT_QUERY = '.jobs[] | select(.name == "verify") | .conclusion // empty';

/** @hime5 msch.verified.passed */
const PASSED = "success";

/** @hime5 msch.verified.failed */
const FAILED = "failure";

/** @hime5 msch.verified.verify-run */
const VerifyRun = Schema.Struct({ id: Schema.Finite });

/** @hime5 msch.verified.verify-runs */
const VerifyRuns = Schema.fromJsonString(Schema.Struct({ workflow_runs: Schema.Array(VerifyRun) }));

/**
 * @hime5 msch.verified.checked-out-commit
 * @internal
 */
export const checkedOutCommit = Effect.gen(function* findCheckedOutCommit() {
  const planned = yield* Config.option(Config.String("GITHUB_SHA"));
  const commit = pipe(planned, Option.filter(Str.isNonEmpty));
  if (Option.isSome(commit)) {
    return commit.value;
  }
  return yield* run("git", ["rev-parse", "HEAD"]);
});

const verdictOf = (repository: string, id: number): ReturnType<typeof run> =>
  run("gh", [
    "api",
    "--paginate",
    `repos/${repository}/actions/runs/${String(id)}/jobs?per_page=100`,
    "--jq",
    VERDICT_QUERY,
  ]);

/** @internal */
export const passedVerify = Effect.fn(function* passedVerify(commit: string) {
  const repository = yield* repositoryOf;
  const listed = yield* ghApiLookup(
    `repos/${repository}/actions/workflows/${WORKFLOW}/runs?head_sha=${commit}&per_page=100`,
  );
  if (Option.isNone(listed)) {
    return yield* ExistenceCheckFailed.make({
      message: `${repository} has no workflow ${WORKFLOW}, and msch publishes only the commits on which the job verify of that workflow passed`,
    });
  }
  const { workflow_runs: runs } = yield* Schema.decodeEffect(VerifyRuns)(listed.value);
  for (const { id } of runs) {
    const verdict = yield* verdictOf(repository, id);
    if (verdict === PASSED || verdict === FAILED) {
      return verdict === PASSED;
    }
  }
  return false;
});
