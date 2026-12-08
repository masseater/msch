import { Option, pipe } from "effect";
import type { Range } from "yaml";
import { isPair, isScalar, parseDocument, visit } from "yaml";

/** @hime5 msch.workflow-run.run-key Key of a workflow step that holds its shell script. */
const RUN_KEY = "run";

/** @hime5 msch.workflow-run.start Offset used when the parser recorded no range for a script. */
const START = 0;

export interface RunScript {
  readonly text: string;
  readonly start: number;
}

const startOf = (range: Readonly<Range> | null | undefined): number =>
  pipe(
    Option.fromNullishOr(range),
    Option.map(([start]) => start),
    Option.getOrElse(() => START),
  );

export const runScriptsOf = (source: string): readonly RunScript[] => {
  const found: RunScript[] = [];
  visit(parseDocument(source), {
    Pair: (_key, pair) => {
      if (
        isPair(pair) &&
        isScalar(pair.key) &&
        pair.key.value === RUN_KEY &&
        isScalar(pair.value) &&
        typeof pair.value.value === "string"
      ) {
        found.push({ text: pair.value.value, start: startOf(pair.value.range) });
      }
    },
  });
  return found;
};
