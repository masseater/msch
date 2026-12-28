import { problemAtPosition } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, pipe } from "effect";

import type { MetExit } from "./met-exits.ts";
import { upstreamExitsMet } from "./upstream-exits.ts";
import type { FileExit } from "./upstream-exits.ts";

/** @hime5 msch.met-exit-problems.rule */
const RULE: Parameters<typeof problemAtPosition>[0] = "met-exit";

/** @hime5 msch.met-exit-problems.first-column */
const FIRST_COLUMN = 1;

/** @hime5 msch.met-exit-problems.verdicts */
const VERDICTS: Readonly<Record<MetExit["outcome"], string>> = {
  met: "is met. Remove the deviation and run verify.",
  unchecked: "could not be checked. Check it by hand or rerun where the lookup is reachable.",
};

const problemOf = ({
  file,
  met: { entry, condition, outcome },
}: FileExit): ReturnType<ReturnType<typeof problemAtPosition>> =>
  problemAtPosition(RULE)(
    file,
    { line: entry.line, column: FIRST_COLUMN },
    `The exit condition ${condition} of ${entry.section} ${entry.key} ${VERDICTS[outcome]}`,
  );

/** @internal */
export const checkMetExits = Effect.fn(function* checkMetExits(root: string) {
  const met = yield* upstreamExitsMet(root);
  return pipe(met, Arr.map(problemOf));
});
