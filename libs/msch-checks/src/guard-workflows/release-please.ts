import { noop, actionOf, runOf, workflowRule } from "@r_masseater/fu4-rules/rules";
import { launchesIn } from "@r_masseater/msch-workspace/shell-launches";
import { Array as Arr, Option, String as Str, pipe } from "effect";

type Text = NonNullable<Parameters<typeof actionOf>[0]["id"]>;

type Visitor = ReturnType<Parameters<typeof workflowRule>[0]["visitor"]>;

/** @hime5 msch.release-please.action */
const RELEASE_PLEASE_ACTION = "googleapis/release-please-action";
/** @hime5 msch.guard-release-please.message */
const RELEASE_PLEASE_MESSAGE =
  "releases with release-please. `msch publish propose` opens the pull request that raises the versions, and `msch publish dispatch` publishes them once it merges.";

const isReleasePlease = (uses: string): boolean =>
  uses === RELEASE_PLEASE_ACTION || Str.startsWith(`${RELEASE_PLEASE_ACTION}@`)(uses);

/** @hime5 msch.release-please.step */
const STEP = 1;

/** @hime5 msch.release-please.third-offset */
const THIRD_OFFSET = 2;

/** @internal */
export const runsPublishMatching = (
  script: string,
  matches: (subcommand: string) => boolean,
): boolean =>
  pipe(
    launchesIn(script),
    Arr.some(({ words }) =>
      pipe(
        words,
        Arr.some(
          (word, index) =>
            word === "msch" &&
            Option.exists(Arr.get(words, index + STEP), (next) => next === "publish") &&
            Option.exists(Arr.get(words, index + THIRD_OFFSET), matches),
        ),
      ),
    ),
  );

const runsPublishSubcommand = (script: string, subcommand: string): boolean =>
  runsPublishMatching(script, (third) => third === subcommand);

/**
 * @hime5 msch.guard-release-please.rule
 * @internal
 */
export const releasePlease = workflowRule({
  description:
    "Reports the release-please action, because msch publish proposes and publishes the releases",
  visitor: (fail): Visitor => ({
    ...noop(),
    step: (step): void => {
      const uses = pipe(
        actionOf(step),
        Option.flatMap(({ uses: text }) => Option.fromNullishOr(text)),
        Option.filter(({ value }) => isReleasePlease(value)),
        Option.toArray,
      );
      for (const found of uses) {
        fail(found, RELEASE_PLEASE_MESSAGE);
      }
    },
  }),
});

/** @hime5 msch.guard-release-please.proposal-message */
const PROPOSAL_MESSAGE =
  "publishes with `msch publish dispatch` but never runs `msch publish propose`. Changes keep the versions main holds, and `msch publish propose` opens the pull request that raises them, so without it a change is never published. Run it after the dispatch.";

/**
 * @hime5 msch.guard-release-please.proposal-rule
 * @internal
 */
export const releaseProposal = workflowRule({
  description:
    "Reports a workflow that runs msch publish dispatch without msch publish propose, which raises the versions",
  visitor: (fail): Visitor => {
    const dispatches: Text[] = [];
    let proposes = false;
    return {
      ...noop(),
      step: (step): void => {
        const run = pipe(
          runOf(step),
          Option.flatMap(({ run: text }) => Option.fromNullishOr(text)),
        );
        if (Option.exists(run, ({ value }) => runsPublishSubcommand(value, "propose"))) {
          proposes = true;
        }
        if (Option.exists(run, ({ value }) => runsPublishSubcommand(value, "dispatch"))) {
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
