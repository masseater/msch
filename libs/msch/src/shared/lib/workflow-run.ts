import { Option, pipe } from "effect";
import type { Range } from "yaml";
import { isPair, isScalar, parseDocument, visit } from "yaml";

/**
 * Key of a workflow step that holds its shell script.
 * @hime5 msch.workflow-run.run-key
 */
const RUN_KEY = "run";

/**
 * Offset used when the parser recorded no range for a script.
 * @hime5 msch.workflow-run.start
 */
const START = 0;

/** A shell script found in a workflow file and the offset where its value begins. */
export interface RunScript {
  readonly text: string;
  readonly start: number;
}

/**
 * Reads the first offset of a YAML node's range, or the beginning of the file when there is no
 * range.
 */
const startOf = (range: Readonly<Range> | null | undefined): number =>
  pipe(
    Option.fromNullishOr(range),
    Option.map(([start]) => start),
    Option.getOrElse(() => START),
  );

/**
 * Finds every shell script a workflow or action file runs, wherever a run key with a string value
 * appears.
 */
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
