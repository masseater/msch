import { defineRule } from "@r_masseater/fu4";
import { keysOf } from "@r_masseater/fu4/rules";
import { Array as Arr, Option, pipe } from "effect";

import { keyNodeOf, rootOf, valuesNamed } from "./yaml.ts";

/**
 * Workflow key that holds a concurrency group, where the queue setting is looked for.
 * @hime5 msch.workflow-queue.concurrency-key
 */
const CONCURRENCY_KEY = "concurrency";

/**
 * Concurrency setting that makes runs wait in line instead of replacing each other.
 * @hime5 msch.workflow-queue.queue-key
 */
const QUEUE_KEY = "queue";

/**
 * Explains that queued runs hold back the newest commit and which cancellation setting to use
 * instead.
 * @hime5 msch.workflow-queue.message
 */
const MESSAGE =
  "queues runs with `queue`. A queued group runs every old push one by one, so a long run holds back the newest commit for hours. Drop `queue`: a job that later pushes redo gets `cancel-in-progress: true`, and a deploy or release job keeps the default, which lets the running one finish and replaces the waiting one with the newest run.";

/**
 * Lint rule that reports queued concurrency groups, because they delay the newest commit behind
 * every older push.
 * @internal
 * @hime5 msch.workflow-queue.rule
 */
export const workflowQueue = defineRule({
  meta: {
    description:
      "Reports queue on a concurrency group, because a queued group holds back the newest commit",
    kinds: ["workflow"],
  },
  check: (context): void => {
    const keys = pipe(
      rootOf(context),
      Option.toArray,
      Arr.flatMap((root) => valuesNamed(CONCURRENCY_KEY)(root)),
      Arr.filter((group) => Arr.contains(keysOf(group), QUEUE_KEY)),
      Arr.flatMap((group) => pipe(Option.some(group), keyNodeOf(QUEUE_KEY), Option.toArray)),
    );
    for (const key of keys) {
      context.report({ line: key.line, column: key.column, message: MESSAGE });
    }
  },
});
