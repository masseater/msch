import { defineRule } from "@r_masseater/fu4";
import { Array as Arr, Option, pipe } from "effect";

import { childOf, entriesOf, keyNodeOf, rootOf, scalarsIn } from "./yaml.ts";

/** @hime5 msch.workflow-path-filter.filter-keys Trigger keys that limit a workflow to changes under listed paths. */
const FILTER_KEYS: readonly string[] = ["paths", "paths-ignore"];

/** @hime5 msch.workflow-path-filter.paths-filter-action Matches a reference to the paths-filter action. */
const PATHS_FILTER_ACTION = /(?:^|\/)paths-filter@/u;

/** @hime5 msch.workflow-path-filter.message Explains that per-path triggers drift from the packages they should cover and that the generic pipeline should decide what changed. */
const MESSAGE =
  "A workflow that reacts to changes under listed paths needs a new entry for every package and drifts from the packages it is meant to cover. Run the generic pipeline on every push and let it decide from the workspace what changed.";

/** @hime5 msch.workflow-path-filter.rule Rule that reports path-based triggers and the paths-filter action in workflows. @internal */
export const workflowPathFilter = defineRule({
  meta: {
    description: "Reports paths and paths-ignore triggers and the paths-filter action",
    kinds: ["workflow"],
  },
  check: (context): void => {
    const root = rootOf(context);
    const triggers = pipe(
      root,
      childOf("on"),
      entriesOf,
      Arr.flatMap(([, trigger]) =>
        pipe(
          FILTER_KEYS,
          Arr.flatMap((key) => pipe(Option.some(trigger), keyNodeOf(key), Option.toArray)),
        ),
      ),
    );
    const actions = pipe(
      Option.toArray(root),
      Arr.flatMap((node) => scalarsIn(node)),
      Arr.filter(({ text }) => PATHS_FILTER_ACTION.test(text)),
    );
    for (const found of [...triggers, ...actions]) {
      context.report({ line: found.line, column: found.column, message: MESSAGE });
    }
  },
});
