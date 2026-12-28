import { yamlKind } from "@r_masseater/fu4";
import type { defineRule } from "@r_masseater/fu4";
import { noop, keysOf, runOf, workflowRule } from "@r_masseater/fu4-rules/rules";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import { runsPublishMatching } from "./release-please.ts";
import { childOf, keyNodeOf, rootOf } from "./yaml.ts";

type YamlNode = NonNullable<
  Parameters<Parameters<typeof defineRule>[0]["check"]>[0]["source"]["yaml"]
>;

type Visitor = ReturnType<Parameters<typeof workflowRule>[0]["visitor"]>;

/** @hime5 msch.publish-trigger.publish */
const PUBLISH_SUBCOMMANDS = new Set(["plan", "npm", "release"]);

/** @hime5 msch.publish-trigger.manual */
const MANUAL = "workflow_dispatch";

/** @hime5 msch.publish-trigger.called */
const CALLED = "workflow_call";

/** @hime5 msch.publish-trigger.publish-workflow */
const PUBLISH_WORKFLOW_PATHS = [
  "/.github/workflows/publish.yml",
  "/.github/workflows/publish.yaml",
] as const;

/** @hime5 msch.publish-trigger.trigger-key */
const TRIGGER_KEY = "on";

/** @hime5 msch.publish-trigger.message */
const MESSAGE =
  "publishes with `msch publish plan`, `npm` or `release` from a trigger other than `workflow_dispatch`. Keep those steps, or the call of the shared publish workflow, in a workflow that only `workflow_dispatch` starts, and start it on a push to main with `msch publish dispatch`. A reusable workflow may also take `workflow_call`, because its callers meet the same rule.";

const isPublishWorkflow = (uses: string): boolean => {
  const beforeRef = Arr.headNonEmpty(Str.split(uses, "@"));
  return pipe(
    PUBLISH_WORKFLOW_PATHS,
    Arr.some((suffix) => Str.endsWith(suffix)(beforeRef)),
  );
};

const runsPublishCommand = (script: string): boolean =>
  runsPublishMatching(script, (third) => PUBLISH_SUBCOMMANDS.has(third));

const triggersOf = (node: YamlNode): readonly string[] => {
  if (node.kind === yamlKind().scalar) {
    return [node.value];
  }
  if (node.kind === yamlKind().sequence) {
    return pipe(
      node.children,
      Arr.map(({ value }) => value),
    );
  }
  return keysOf(node);
};

/**
 * @hime5 msch.publish-trigger.rule
 * @internal
 */
export const publishTrigger = workflowRule({
  description:
    "Reports msch publish steps, or a call of the shared publish workflow, in a workflow that something other than workflow_dispatch starts",
  visitor: (fail, context): Visitor => {
    const publishing: string[] = [];
    return {
      ...noop(),
      jobPre: (job): void => {
        const calls = pipe(
          Option.fromNullishOr(job.workflowCall),
          Option.flatMap(({ uses }) => Option.fromNullishOr(uses)),
          Option.exists(({ value }) => isPublishWorkflow(value)),
        );
        if (calls) {
          publishing.push(MANUAL);
        }
      },
      step: (step): void => {
        const publishes = pipe(
          runOf(step),
          Option.flatMap(({ run }) => Option.fromNullishOr(run)),
          Option.exists(({ value }) => runsPublishCommand(value)),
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
