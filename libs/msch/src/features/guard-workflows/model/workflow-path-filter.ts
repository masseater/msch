import { defineRule } from "@r_masseater/fu4";
import { Array as Arr, Option, pipe } from "effect";

import { childOf, entriesOf, keyNodeOf, rootOf, scalarsIn } from "./yaml.ts";

const FILTER_KEYS: readonly string[] = ["paths", "paths-ignore"];
const PATHS_FILTER_ACTION = /(?:^|\/)paths-filter@/u;
const MESSAGE =
  "A workflow that reacts to changes under listed paths needs a new entry for every package and drifts from the packages it is meant to cover. Run the generic pipeline on every push and let it decide from the workspace what changed.";

/** @internal */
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
