import { listOf, sectionOf } from "@r_masseater/msch-workspace/merge-value";
import { Array as Arr, Record as Rec, pipe } from "effect";

import type { Expectations, FinalConfig, Weakening } from "./config-sections.ts";
import { covers } from "./git-hooks.ts";

const hookWeakenings = (config: FinalConfig, expected: Expectations): readonly Weakening[] => {
  const hooks = sectionOf(config.gitHooks);
  const tasks = sectionOf(sectionOf(config.run)["tasks"]);
  return pipe(
    Rec.toEntries(expected.gitHooks),
    Arr.flatMap(([hook, commands]) =>
      pipe(
        commands,
        Arr.filter((built) => !Arr.some(listOf(hooks[hook]), covers(tasks)(built))),
        Arr.map((built): Weakening => ({
          anchor: "gitHooks",
          message: `The ${hook} hook does not run \`${built}\`, which msch puts there. Add commands to a hook or wrap them, but keep the ones defineConfig builds.`,
        })),
      ),
    ),
  );
};

/** @internal */
export const sectionWeakenings = (
  config: FinalConfig,
  expected: Expectations,
): readonly Weakening[] => [...hookWeakenings(config, expected)];
