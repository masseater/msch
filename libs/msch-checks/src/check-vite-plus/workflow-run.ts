import { Array as Arr, Option, Predicate, pipe } from "effect";
import type { Range } from "yaml";
import { isPair, isScalar, parseAllDocuments, visit } from "yaml";

/** @hime5 msch.workflow-run.run-key */
const RUN_KEY = "run";

/** @hime5 msch.workflow-run.start */
const START = 0;

/** @hime5 msch.workflow-run.run-script */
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
  for (const document of Arr.fromIterable(parseAllDocuments(source))) {
    visit(document, {
      Pair: (_key, pair) => {
        if (
          isPair(pair) &&
          isScalar(pair.key) &&
          pair.key.value === RUN_KEY &&
          isScalar(pair.value) &&
          Predicate.isString(pair.value.value)
        ) {
          found.push({ text: pair.value.value, start: startOf(pair.value.range) });
        }
      },
    });
  }
  return found;
};
