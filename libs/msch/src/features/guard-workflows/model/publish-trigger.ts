import type { YamlNode } from "@r_masseater/fu4";
import { NOOP, keysOf, runOf, workflowRule } from "@r_masseater/fu4/rules";
import type { Visitor } from "@r_masseater/fu4/rules";
import { Array as Arr, Option, pipe } from "effect";

import { childOf, keyNodeOf, rootOf } from "./yaml.ts";

/**
 * Matches a run step that plans, publishes to npm or makes a GitHub release with msch.
 * @hime5 msch.publish-trigger.publish
 */
const PUBLISH = /\bmsch\s+publish\s+(?:plan|npm|release)\b/u;

/**
 * Trigger of a workflow started by hand, the only one allowed to publish.
 * @hime5 msch.publish-trigger.manual
 */
const MANUAL = "workflow_dispatch";

/**
 * Trigger of a reusable workflow, allowed because its callers meet the same rule.
 * @hime5 msch.publish-trigger.called
 */
const CALLED = "workflow_call";

/**
 * Matches a job that calls the shared publish workflow.
 * @hime5 msch.publish-trigger.publish-workflow
 */
const PUBLISH_WORKFLOW = /\/\.github\/workflows\/publish\.ya?ml(?:@|$)/u;

/**
 * Workflow key that lists what starts it.
 * @hime5 msch.publish-trigger.trigger-key
 */
const TRIGGER_KEY = "on";

/**
 * Explains that publishing belongs in a manually started workflow that a push dispatches with msch.
 * @hime5 msch.publish-trigger.message
 */
const MESSAGE =
  "publishes with `msch publish plan`, `npm` or `release` from a trigger other than `workflow_dispatch`. Keep those steps, or the call of the shared publish workflow, in a workflow that only `workflow_dispatch` starts, and start it on a push to main with `msch publish dispatch`. A reusable workflow may also take `workflow_call`, because its callers meet the same rule.";

/**
 * Event names a workflow's on key lists, whether written as one scalar, a sequence or a mapping.
 */
const triggersOf = (node: YamlNode): readonly string[] => {
  if (node.kind === "scalar") {
    return [node.value];
  }
  if (node.kind === "sequence") {
    return pipe(
      node.children,
      Arr.map(({ value }) => value),
    );
  }
  return keysOf(node);
};

/**
 * Rule that reports publishing steps or calls in a workflow that events other than manual dispatch
 * or a workflow call can start.
 * @internal
 * @hime5 msch.publish-trigger.rule
 */
export const publishTrigger = workflowRule({
  description:
    "Reports msch publish steps, or a call of the shared publish workflow, in a workflow that something other than workflow_dispatch starts",
  visitor: (fail, context): Visitor => {
    const publishing: string[] = [];
    return {
      ...NOOP,
      jobPre: (job): void => {
        const calls = pipe(
          Option.fromNullishOr(job.workflowCall),
          Option.flatMap(({ uses }) => Option.fromNullishOr(uses)),
          Option.exists(({ value }) => PUBLISH_WORKFLOW.test(value)),
        );
        if (calls) {
          publishing.push(MANUAL);
        }
      },
      step: (step): void => {
        const publishes = pipe(
          runOf(step),
          Option.flatMap(({ run }) => Option.fromNullishOr(run)),
          Option.exists(({ value }) => PUBLISH.test(value)),
        );
        if (publishes) {
          publishing.push(MANUAL);
        }
      },
      workflowPost: (): void => {
        const root = rootOf(context);
        const triggers = pipe(
          childOf(TRIGGER_KEY)(root),
          Option.map(triggersOf),
          Option.getOrElse((): readonly string[] => []),
        );
        const manualOnly = pipe(
          triggers,
          Arr.every((trigger) => trigger === MANUAL || trigger === CALLED),
        );
        if (Arr.isReadonlyArrayNonEmpty(publishing) && !manualOnly) {
          for (const key of pipe(root, keyNodeOf(TRIGGER_KEY), Option.toArray)) {
            fail(key, MESSAGE);
          }
        }
      },
    };
  },
});
