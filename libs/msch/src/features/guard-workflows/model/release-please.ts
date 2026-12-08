import { NOOP, actionOf, runOf, workflowRule } from "@r_masseater/fu4/rules";
import type { Text, Visitor } from "@r_masseater/fu4/rules";
import { Option, pipe } from "effect";

const RELEASE_PLEASE = /^googleapis\/release-please-action(?:@|$)/u;
const RELEASE_PLEASE_MESSAGE =
  "releases with release-please. `msch publish propose` opens the pull request that raises the versions, and `msch publish dispatch` publishes them once it merges.";

/** @internal */
export const releasePlease = workflowRule({
  description:
    "Reports the release-please action, because msch publish proposes and publishes the releases",
  visitor: (fail): Visitor => ({
    ...NOOP,
    step: (step): void => {
      const uses = pipe(
        actionOf(step),
        Option.flatMap(({ uses: text }) => Option.fromNullishOr(text)),
        Option.filter(({ value }) => RELEASE_PLEASE.test(value)),
        Option.toArray,
      );
      for (const found of uses) {
        fail(found, RELEASE_PLEASE_MESSAGE);
      }
    },
  }),
});

const DISPATCH = /\bmsch\s+publish\s+dispatch\b/u;
const PROPOSE = /\bmsch\s+publish\s+propose\b/u;
const PROPOSAL_MESSAGE =
  "publishes with `msch publish dispatch` but never runs `msch publish propose`. Changes keep the versions main holds, and `msch publish propose` opens the pull request that raises them, so without it a change is never published. Run it after the dispatch.";

/** @internal */
export const releaseProposal = workflowRule({
  description:
    "Reports a workflow that runs msch publish dispatch without msch publish propose, which raises the versions",
  visitor: (fail): Visitor => {
    const dispatches: Text[] = [];
    let proposes = false;
    return {
      ...NOOP,
      step: (step): void => {
        const run = pipe(
          runOf(step),
          Option.flatMap(({ run: text }) => Option.fromNullishOr(text)),
        );
        if (Option.exists(run, ({ value }) => PROPOSE.test(value))) {
          proposes = true;
        }
        if (Option.exists(run, ({ value }) => DISPATCH.test(value))) {
          dispatches.push(...Option.toArray(run));
        }
      },
      workflowPost: (): void => {
        if (proposes) {
          return;
        }
        for (const node of dispatches) {
          fail(node, PROPOSAL_MESSAGE);
        }
      },
    };
  },
});
