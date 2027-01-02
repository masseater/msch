import { problemAtIndex } from "@r_masseater/msch-workspace/text-position";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { taskOwners, waitsForNothing } from "./task-owners.ts";
import { waitedTasksIn } from "./waited-tasks.ts";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.empty-wait.rule */
const RULE: RuleName = "empty-wait";

/** @internal */
export const emptyWaits = Effect.fn(function* emptyWaits(root: string) {
  const owners = yield* taskOwners(root);
  const waitsInVain = waitsForNothing(owners);
  return pipe(
    owners,
    Arr.flatMap(({ directory, manifest, config }) =>
      pipe(
        Option.toArray(config),
        Arr.flatMap(({ file, source, program }): readonly Problem[] =>
          pipe(
            waitedTasksIn(program),
            Arr.filter(waitsInVain(manifest)),
            Arr.map(({ task, start, sections }) =>
              problemAtIndex(RULE)(file, source)(
                start,
                `No workspace that ${directory} lists in ${Arr.join(sections, " or ")} has a ${task} task, so this entry waits for nothing. Name the section that holds the workspace to wait for, or remove the entry.`,
              ),
            ),
          ),
        ),
      ),
    ),
  );
});
