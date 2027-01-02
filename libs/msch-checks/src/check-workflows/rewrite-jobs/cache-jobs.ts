import { Array as Arr, Option, String as Str, pipe } from "effect";
import { isMap } from "yaml";

import { CACHE_WORKFLOW_SOURCE, MAINTAIN_WORKFLOW } from "#/check-workflows/shared-actions.ts";
import { usesOf } from "#/check-workflows/yaml-nodes.ts";

import { CACHE_WORKFLOW } from "./cache-workflow-file.ts";
import { appendFinished, jobPairs, reportsFinish } from "./finish-jobs.ts";
import { verifies } from "./job-edits.ts";

/** @hime5 msch.cache-jobs.maintain-call */
const MAINTAIN_CALL = `${MAINTAIN_WORKFLOW}@`;

const verifiesAgain = (job: unknown): boolean =>
  pipe(Option.liftPredicate(job, isMap), Option.exists(verifies));

const maintains = (job: unknown): boolean => pipe(usesOf(job), Str.startsWith(MAINTAIN_CALL));

const withFinishOf = (jobs: readonly unknown[]): string => {
  if (pipe(jobs, Arr.some(reportsFinish))) {
    return appendFinished(CACHE_WORKFLOW_SOURCE);
  }
  return CACHE_WORKFLOW_SOURCE;
};

/** @internal */
export const withoutCacheVerify = ({
  name,
  source,
}: {
  readonly name: string;
  readonly source: string;
}): string => {
  if (name !== CACHE_WORKFLOW) {
    return source;
  }
  const jobs = pipe(
    jobPairs(source),
    Arr.map(({ value }) => value),
  );
  const isKnown = (job: unknown): boolean =>
    verifiesAgain(job) || maintains(job) || reportsFinish(job);
  if (pipe(jobs, Arr.some(verifiesAgain)) && pipe(jobs, Arr.every(isKnown))) {
    return withFinishOf(jobs);
  }
  return source;
};
