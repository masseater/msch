import { defineRule } from "@r_masseater/fu4";
import { launchesIn } from "@r_masseater/msch-workspace/shell-launches";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import { CONCURRENCY_POLICY } from "./workflow-queue.ts";
import {
  beforeRefOf,
  childOf,
  entriesOf,
  itemsOf,
  keyNodeOf,
  rootOf,
  stringOf,
  triggersOf,
} from "./yaml.ts";
import type { YamlNode } from "./yaml.ts";

/** @hime5 msch.workflow-concurrency.redone-events */
const REDONE_EVENTS: readonly string[] = ["push", "pull_request"];

/** @hime5 msch.workflow-concurrency.verify-action */
const VERIFY_ACTION = "/shared-actions/verify";

/** @hime5 msch.workflow-concurrency.verify-commands */
const VERIFY_COMMANDS: readonly (readonly string[])[] = [
  ["vp", "run", "verify"],
  ["vp", "run", "ci"],
];

/** @hime5 msch.workflow-concurrency.shipping-workflows */
const SHIPPING_WORKFLOWS: readonly string[] = ["deploy.yml", "publish.yml", "release.yml"];

/** @hime5 msch.workflow-concurrency.shipping-subcommands */
const SHIPPING_SUBCOMMANDS: readonly string[] = ["npm", "release", "dispatch", "propose"];

/** @hime5 msch.workflow-concurrency.shipping-commands */
const SHIPPING_COMMANDS: readonly (readonly string[])[] = [
  ["vp", "run", "deploy"],
  ["alchemy", "deploy"],
  ["wrangler", "deploy"],
  ["npm", "publish"],
  ...pipe(
    SHIPPING_SUBCOMMANDS,
    Arr.map((command) => ["msch", "publish", command]),
  ),
  ...pipe(
    SHIPPING_WORKFLOWS,
    Arr.map((file) => ["gh", "workflow", "run", file]),
  ),
];

/** @hime5 msch.workflow-concurrency.event-name */
const EVENT_NAME = "github.event_name";

/** @hime5 msch.workflow-concurrency.called-event */
const CALLED_EVENT = "workflow_call";

/** @hime5 msch.workflow-concurrency.several */
const SEVERAL = 2;

/** @hime5 msch.workflow-concurrency.uncancelled-message */
const UNCANCELLED = `verifies every push without \`cancel-in-progress: true\` on the job's \`concurrency\`. ${CONCURRENCY_POLICY}`;

/** @hime5 msch.workflow-concurrency.cancelled-message */
const CANCELLED = `deploys or releases with \`cancel-in-progress: true\`, so a newer run leaves it half done. ${CONCURRENCY_POLICY}`;

/** @hime5 msch.workflow-concurrency.shared-group-message */
const SHARED_GROUP = `groups the runs of several events together, so a push cancels the scheduled run. Put \`\${{ ${EVENT_NAME} }}\` in the \`group\`.`;

/** @hime5 msch.workflow-concurrency.job */
type Job = Readonly<{ name: YamlNode; node: Option.Option<YamlNode> }>;

/** @hime5 msch.workflow-concurrency.finding */
type Finding = Readonly<{ at: YamlNode; message: string }>;

const textAt =
  (key: string) =>
  (node: Option.Option<YamlNode>): Option.Option<string> =>
    pipe(
      node,
      childOf(key),
      stringOf,
      Option.map(({ text }) => text),
    );

const launches =
  (commands: readonly (readonly string[])[]) =>
  (script: string): boolean =>
    pipe(
      launchesIn(script),
      Arr.some(({ words }) =>
        pipe(commands, Arr.some(Arr.every((word) => Arr.contains(words, word)))),
      ),
    );

const stepsOf = ({ node }: Job): readonly Option.Option<YamlNode>[] =>
  pipe(node, childOf("steps"), itemsOf, Arr.map(Option.some));

const runsAny = (job: Job, commands: readonly (readonly string[])[]): boolean =>
  pipe(
    stepsOf(job),
    Arr.some((step) => pipe(step, textAt("run"), Option.exists(launches(commands)))),
  );

const verifies = (job: Job): boolean =>
  runsAny(job, VERIFY_COMMANDS) ||
  pipe(
    stepsOf(job),
    Arr.some((step) =>
      pipe(
        step,
        textAt("uses"),
        Option.exists((uses) => Str.endsWith(VERIFY_ACTION)(beforeRefOf(uses))),
      ),
    ),
  );

const ships = (job: Job): boolean =>
  runsAny(job, SHIPPING_COMMANDS) ||
  pipe(
    job.node,
    textAt("uses"),
    Option.exists((uses) =>
      pipe(
        SHIPPING_WORKFLOWS,
        Arr.some((file) => Str.endsWith(`/workflows/${file}`)(beforeRefOf(uses))),
      ),
    ),
  );

const cancelOf = (owner: Option.Option<YamlNode>): Option.Option<string> =>
  pipe(owner, childOf("concurrency"), textAt("cancel-in-progress"));

const groupOf = (owner: Option.Option<YamlNode>): Option.Option<string> => {
  const concurrency = pipe(owner, childOf("concurrency"));
  return pipe(
    concurrency,
    textAt("group"),
    Option.orElse(() =>
      pipe(
        stringOf(concurrency),
        Option.map(({ text }) => text),
      ),
    ),
  );
};

const verifyFinding = (
  root: Option.Option<YamlNode>,
  { name, node }: Job,
  events: readonly string[],
): readonly Finding[] => {
  const owner = pipe(
    [node, root],
    Arr.findFirst((each) =>
      pipe(
        cancelOf(each),
        Option.exists((cancel) => cancel !== "false"),
      ),
    ),
  );
  if (Option.isNone(owner)) {
    return [{ at: name, message: UNCANCELLED }];
  }
  const shared = pipe(
    groupOf(owner.value),
    Option.exists((group) => !Str.includes(EVENT_NAME)(group)),
  );
  const own = pipe(
    events,
    Arr.filter((event) => event !== CALLED_EVENT),
  );
  if (shared && own.length >= SEVERAL) {
    return [{ at: name, message: SHARED_GROUP }];
  }
  return [];
};

const findingsIn = (root: Option.Option<YamlNode>): readonly Finding[] => {
  const events = pipe(
    root,
    childOf("on"),
    Option.map(triggersOf),
    Option.getOrElse(Arr.empty<string>),
  );
  const redone = pipe(
    events,
    Arr.some((event) => Arr.contains(REDONE_EVENTS, event)),
  );
  const jobs = pipe(root, childOf("jobs"));
  return pipe(
    entriesOf(jobs),
    Arr.flatMap(([key, node]) =>
      pipe(
        jobs,
        keyNodeOf(key),
        Option.map((name): Job => ({ name, node: Option.some(node) })),
        Option.toArray,
      ),
    ),
    Arr.flatMap((job): readonly Finding[] => {
      if (ships(job)) {
        return pipe(
          cancelOf(job.node),
          Option.filter((cancel) => cancel === "true"),
          Option.map((): Finding => ({ at: job.name, message: CANCELLED })),
          Option.toArray,
        );
      }
      if (redone && verifies(job)) {
        return verifyFinding(root, job, events);
      }
      return [];
    }),
  );
};

/**
 * @hime5 msch.workflow-concurrency.rule
 * @internal
 */
export const workflowConcurrency = defineRule({
  meta: {
    description:
      "Reports a verify job that a later push does not cancel, and a deploy or release job that it does",
    kinds: ["workflow"],
  },
  check: (context): void => {
    for (const { at, message } of findingsIn(rootOf(context))) {
      context.report({ line: at.line, column: at.column, message });
    }
  },
});
