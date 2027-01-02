import { Array as Arr, Option, String as Str, pipe } from "effect";
import { isMap, parseDocument } from "yaml";
import type { Pair } from "yaml";

import { reusableJobText } from "#/check-workflows/job-text.ts";
import { workflowPath } from "#/check-workflows/shared-actions.ts";
import { applyEdits, scalarText, usesOf } from "#/check-workflows/yaml-nodes.ts";
import type { Edit } from "#/check-workflows/yaml-nodes.ts";

import { endOf } from "./node-range.ts";
import { keyStart } from "./step-inputs.ts";

/** @hime5 msch.finish-jobs.finished-workflow */
const FINISHED_WORKFLOW = "finished.yml";

/** @hime5 msch.finish-jobs.finished-call */
const FINISHED_CALL = `${workflowPath(FINISHED_WORKFLOW)}@`;

/** @hime5 msch.finish-jobs.start */
const START = 0;

/** @hime5 msch.finish-jobs.tail */
const TAIL = 1;

/** @hime5 msch.finish-jobs.step */
const STEP = 1;

const singleTrailingNewline = (text: string): string => {
  if (!Str.endsWith("\n")(text)) {
    return text;
  }
  let trimmed = text;
  while (Str.endsWith("\n")(trimmed)) {
    trimmed = Str.slice(START, trimmed.length - TAIL)(trimmed);
  }
  return `${trimmed}\n`;
};

/** @internal */
export const reportsFinish = (job: unknown): boolean =>
  pipe(
    Option.liftPredicate(job, isMap),
    Option.exists((map) => pipe(usesOf(map), Str.startsWith(FINISHED_CALL))),
  );

/** @internal */
export const jobPairs = (source: string): readonly Pair[] =>
  pipe(
    Option.liftPredicate(parseDocument(source).get("jobs", true), isMap),
    Option.map(({ items }): readonly Pair[] => items),
    Option.getOrElse((): readonly Pair[] => []),
  );

const jobsEnd = (source: string): number =>
  pipe(
    endOf(parseDocument(source).get("jobs", true)),
    Option.getOrElse(() => source.length),
  );

const finishEdits = (source: string): readonly Edit[] => {
  const pairs = jobPairs(source);
  return pipe(
    pairs,
    Arr.map((pair, index) => ({ pair, next: Arr.get(pairs, index + STEP) })),
    Arr.filter(({ pair }) => reportsFinish(pair.value)),
    Arr.flatMap(({ pair, next }) =>
      pipe(
        keyStart(source, pair),
        Option.map((start) => ({
          start,
          end: pipe(
            next,
            Option.flatMap((following) => keyStart(source, following)),
            Option.getOrElse(() => jobsEnd(source)),
          ),
          text: "",
        })),
        Option.toArray,
      ),
    ),
  );
};

const finishedText = (jobs: readonly string[]): string =>
  reusableJobText({
    name: "finished",
    needs: jobs,
    condition: "always()",
    permissions: ["actions: read", "contents: read"],
    uses: workflowPath(FINISHED_WORKFLOW),
  });

/** @internal */
export const appendFinished = (source: string): string =>
  pipe(
    jobPairs(source),
    Arr.map(({ key }) => scalarText(key)),
    Arr.match({
      onEmpty: () => source,
      onNonEmpty: (jobs) => {
        const at = jobsEnd(source);
        return applyEdits({ source, edits: [{ start: at, end: at, text: finishedText(jobs) }] });
      },
    }),
  );

/** @internal */
export const withFinishJob = (source: string): string =>
  pipe(
    finishEdits(source),
    Arr.match({
      onEmpty: () => source,
      onNonEmpty: (edits) => appendFinished(singleTrailingNewline(applyEdits({ source, edits }))),
    }),
  );
