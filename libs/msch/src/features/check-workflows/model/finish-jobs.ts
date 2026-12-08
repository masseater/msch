import { Array as Arr, Option, String as Str, pipe } from "effect";
import { isMap, parseDocument } from "yaml";
import type { Pair } from "yaml";

import { FINISHED_WORKFLOW, pinned, workflowPath } from "./shared-actions.ts";
import { keyStart } from "./step-inputs.ts";
import { applyEdits, endOf, itemsOf, scalarText, usesOf } from "./yaml-nodes.ts";
import type { Edit } from "./yaml-nodes.ts";

/**
 * Shared-action steps that already report a run's end, marking a job the shared finished workflow
 * replaces.
 * @hime5 msch.finish-jobs.finished-step
 */
const FINISHED_STEP = /\/shared-actions\/(?:ci-telemetry|wake)@/u;

/**
 * Prefix of a job calling the shared finished workflow at any ref.
 * @hime5 msch.finish-jobs.finished-call
 */
const FINISHED_CALL = `${workflowPath(FINISHED_WORKFLOW)}@`;

/**
 * Blank lines at the end of a workflow, collapsed to one after removing old finish jobs.
 * @hime5 msch.finish-jobs.trailing-newlines
 */
const TRAILING_NEWLINES = /\n+$/u;

/**
 * Offset of the following job, whose start ends the removed range of a finish job.
 * @hime5 msch.finish-jobs.next
 */
const NEXT = 1;

/**
 * One YAML indentation level used when writing the finished job.
 * @hime5 msch.finish-jobs.indent
 */
const INDENT = "  ";

/**
 * Tells whether a job reports the end of a run, either by calling the finished workflow or by a
 * telemetry or wake step.
 * @internal
 */
export const reportsFinish = (job: unknown): boolean =>
  pipe(
    Option.liftPredicate(job, isMap),
    Option.exists(
      (map) =>
        pipe(usesOf(map), Str.startsWith(FINISHED_CALL)) ||
        pipe(
          itemsOf(map.get("steps", true)),
          Arr.some((step) => FINISHED_STEP.test(usesOf(step))),
        ),
    ),
  );

/** Entries of a workflow's jobs map, or none when it has no jobs. */
const jobPairs = (source: string): readonly Pair[] =>
  pipe(
    Option.liftPredicate(parseDocument(source).get("jobs", true), isMap),
    Option.map(({ items }): readonly Pair[] => items),
    Option.getOrElse((): readonly Pair[] => []),
  );

/** Offset where the jobs map ends, or the end of the source when it cannot be found. */
const jobsEnd = (source: string): number =>
  pipe(
    endOf(parseDocument(source).get("jobs", true)),
    Option.getOrElse(() => source.length),
  );

/**
 * Edits that remove every job reporting a run's end, so one shared finished job can replace them.
 */
const finishEdits = (source: string): readonly Edit[] => {
  const pairs = jobPairs(source);
  return pipe(
    pairs,
    Arr.map((pair, index) => ({ pair, next: Arr.get(pairs, index + NEXT) })),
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

/**
 * YAML of the job that calls the shared finished workflow after all the given jobs, even when they
 * fail.
 */
const finishedText = (jobs: readonly string[]): string =>
  pipe(
    [
      "",
      `${INDENT}finished:`,
      `${INDENT}${INDENT}needs: [${Arr.join(jobs, ", ")}]`,
      `${INDENT}${INDENT}if: always()`,
      `${INDENT}${INDENT}permissions:`,
      `${INDENT}${INDENT}${INDENT}actions: read`,
      `${INDENT}${INDENT}${INDENT}contents: read`,
      `${INDENT}${INDENT}uses: ${pinned(workflowPath(FINISHED_WORKFLOW))}`,
    ],
    Arr.map((line) => `${line}\n`),
    Arr.join(""),
  );

/** Appends the finished job, waiting on every job, at the end of the jobs map. */
const appendFinished = (source: string): string =>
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

/**
 * Replaces a workflow's own end-of-run reporting jobs with a single call to the shared finished
 * workflow.
 * @internal
 */
export const withFinishJob = (source: string): string =>
  pipe(
    finishEdits(source),
    Arr.match({
      onEmpty: () => source,
      onNonEmpty: (edits) =>
        appendFinished(pipe(applyEdits({ source, edits }), Str.replace(TRAILING_NEWLINES, "\n"))),
    }),
  );
