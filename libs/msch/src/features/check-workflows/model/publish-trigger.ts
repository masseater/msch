import { Array as Arr, Option, pipe } from "effect";
import { parseDocument } from "yaml";

import type { RuleName } from "#/shared/lib/problem.ts";
import { runScriptsOf } from "#/shared/lib/workflow-run.ts";

import { keyOffsetIn, pairIn, triggersOf, workflowCheck } from "./workflow-yaml.ts";

const RULE: RuleName = "publish-trigger";
const PUBLISH = /\bmsch\s+publish\s+(?:plan|npm|release)\b/u;
const MANUAL = "workflow_dispatch";
const TRIGGER_KEY = "on";
const MESSAGE =
  "publishes with `msch publish plan`, `npm` or `release` from a trigger other than `workflow_dispatch`. Keep those steps in a workflow that only `workflow_dispatch` starts, and start it on a push to main with `msch publish dispatch`.";

const publishTriggerOffsetsOf = (source: string): readonly number[] => {
  const publishes = pipe(
    runScriptsOf(source),
    Arr.some(({ text }) => PUBLISH.test(text)),
  );
  if (!publishes) {
    return [];
  }
  const { contents } = parseDocument(source);
  const triggers = pipe(
    pairIn(TRIGGER_KEY)(contents),
    Option.map(({ value }) => triggersOf(value)),
    Option.getOrElse((): readonly string[] => []),
  );
  if (
    pipe(
      triggers,
      Arr.every((trigger) => trigger === MANUAL),
    )
  ) {
    return [];
  }
  return Option.toArray(keyOffsetIn(TRIGGER_KEY)(contents));
};

/** @internal */
export const checkPublishTrigger = workflowCheck({
  rule: RULE,
  message: MESSAGE,
  offsetsOf: publishTriggerOffsetsOf,
});
