import { Array as Arr, Option, String as Str, pipe } from "effect";
import { isMap, parseDocument } from "yaml";
import type { Pair } from "yaml";

import { FINISHED_WORKFLOW, pinned, workflowPath } from "./shared-actions.ts";
import { keyStart } from "./step-inputs.ts";
import { applyEdits, endOf, itemsOf, scalarText, usesOf } from "./yaml-nodes.ts";
import type { Edit } from "./yaml-nodes.ts";

/** @hime5 msch.finish-jobs.finished-step */
const FINISHED_STEPS = ["/shared-actions/ci-telemetry@", "/shared-actions/wake@"] as const;

/** @hime5 msch.finish-jobs.finished-call */
const FINISHED_CALL = `${workflowPath(FINISHED_WORKFLOW)}@`;

/** @hime5 msch.finish-jobs.start */
const START = 0;

/** @hime5 msch.finish-jobs.next */
const NEXT = 1;

/** @hime5 msch.finish-jobs.indent */
const INDENT = "  ";

const isFinishedStep = (uses: string): boolean =>
  pipe(
    FINISHED_STEPS,
    Arr.some((step) => Str.includes(step)(uses)),
  );

const singleTrailingNewline = (text: string): string => {
  if (!Str.endsWith("\n")(text)) {
    return text;
  }
  let trimmed = text;
  while (Str.endsWith("\n")(trimmed)) {
    trimmed = Str.slice(START, trimmed.length - NEXT)(trimmed);
  }
  return `${trimmed}\n`;
};

/** @internal */
export const reportsFinish = (job: unknown): boolean =>
  pipe(
    Option.liftPredicate(job, isMap),
    Option.exists(
      (map) =>
        pipe(usesOf(map), Str.startsWith(FINISHED_CALL)) ||
        pipe(
          itemsOf(map.get("steps", true)),
          Arr.some((step) => isFinishedStep(usesOf(step))),
        ),
    ),
  );

const jobPairs = (source: string): readonly Pair[] =>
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

/** @internal */
export const withFinishJob = (source: string): string =>
  pipe(
    finishEdits(source),
    Arr.match({
      onEmpty: () => source,
      onNonEmpty: (edits) => appendFinished(singleTrailingNewline(applyEdits({ source, edits }))),
    }),
  );
