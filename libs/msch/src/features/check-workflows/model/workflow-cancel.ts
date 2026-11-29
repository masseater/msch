import { Array as Arr, Option, pipe } from "effect";
import { isScalar, parseDocument } from "yaml";

import type { RuleName } from "#/shared/lib/problem.ts";

import { keyOffsetIn, pairIn, triggersOf, workflowCheck } from "./workflow-yaml.ts";

const RULE: RuleName = "workflow-cancel";
const PUSH = "push";
const TRIGGER_KEY = "on";
const CONCURRENCY_KEY = "concurrency";
const CANCEL_KEY = "cancel-in-progress";
const TRUE = "true";
const MESSAGE =
  "cancels in progress for the whole workflow that a push starts. A newer push then stops a deploy that is running and leaves it half done. Put `cancel-in-progress: true` on the `concurrency` of the jobs that a later push redoes, and leave the deploy and release jobs on the default.";

const cancelsOnPush = (contents: unknown): boolean =>
  pipe(
    pairIn(TRIGGER_KEY)(contents),
    Option.map(({ value }) => triggersOf(value)),
    Option.exists(Arr.contains(PUSH)),
  );

const cancelOffsetsOf = (source: string): readonly number[] => {
  const { contents } = parseDocument(source);
  if (!cancelsOnPush(contents)) {
    return [];
  }
  return pipe(
    pairIn(CONCURRENCY_KEY)(contents),
    Option.flatMap((concurrency) =>
      pipe(
        pairIn(CANCEL_KEY)(concurrency.value),
        Option.filter(({ value }) => isScalar(value) && String(value.value) === TRUE),
        Option.flatMap(() => keyOffsetIn(CANCEL_KEY)(concurrency.value)),
      ),
    ),
    Option.toArray,
  );
};

/** @internal */
export const checkWorkflowCancel = workflowCheck({
  rule: RULE,
  message: MESSAGE,
  offsetsOf: cancelOffsetsOf,
});
