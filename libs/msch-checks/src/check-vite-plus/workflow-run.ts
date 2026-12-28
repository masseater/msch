import { YAML_EXTENSIONS } from "@r_masseater/msch-vocabulary";
import { Array as Arr, Option, Predicate, pipe } from "effect";
import type { Range } from "yaml";
import { isMap, isPair, isScalar, isSeq, parseAllDocuments } from "yaml";

export { GIT_ATTR_EXCLUDED } from "@r_masseater/msch-vocabulary";

/** @hime5 msch.workflow-run.step-file-globs */
export const STEP_FILE_GLOBS: readonly string[] = pipe(
  YAML_EXTENSIONS,
  Arr.flatMap((ext) => [`:(glob).github/workflows/*${ext}`, `:(glob)**/action${ext}`]),
);

/** @hime5 msch.workflow-run.run-key */
const RUN_KEY = "run";

/** @hime5 msch.workflow-run.jobs-key */
const JOBS_KEY = "jobs";

/** @hime5 msch.workflow-run.runs-key */
const RUNS_KEY = "runs";

/** @hime5 msch.workflow-run.steps-key */
const STEPS_KEY = "steps";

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

const mapField = (node: unknown, key: string): Option.Option<unknown> => {
  if (!isMap(node)) {
    return Option.none();
  }
  return pipe(
    node.items,
    Arr.findFirst((item) => isPair(item) && isScalar(item.key) && item.key.value === key),
    Option.map((pair) => pair.value),
  );
};

const runScriptOfStep = (step: unknown): readonly RunScript[] =>
  pipe(
    mapField(step, RUN_KEY),
    Option.filter(
      (
        node,
      ): node is ReturnType<typeof parseAllDocuments>[number]["contents"] & {
        readonly value: string;
        readonly range: Range | null | undefined;
      } => isScalar(node) && Predicate.isString(node.value),
    ),
    Option.map((node): RunScript => ({ text: node.value, start: startOf(node.range) })),
    Option.toArray,
  );

const stepsRunsOf = (owner: unknown): readonly RunScript[] =>
  pipe(
    mapField(owner, STEPS_KEY),
    Option.filter(isSeq),
    Option.map((seq) => pipe(seq.items, Arr.flatMap(runScriptOfStep))),
    Option.getOrElse((): readonly RunScript[] => []),
  );

const jobRunsOf = (contents: unknown): readonly RunScript[] =>
  pipe(
    mapField(contents, JOBS_KEY),
    Option.filter(isMap),
    Option.map((jobs) =>
      pipe(
        jobs.items,
        Arr.flatMap((pair) => {
          if (isPair(pair)) {
            return stepsRunsOf(pair.value);
          }
          return [];
        }),
      ),
    ),
    Option.getOrElse((): readonly RunScript[] => []),
  );

const actionRunsOf = (contents: unknown): readonly RunScript[] =>
  pipe(
    mapField(contents, RUNS_KEY),
    Option.map(stepsRunsOf),
    Option.getOrElse(() => []),
  );

export const runScriptsOf = (source: string): readonly RunScript[] =>
  pipe(
    Arr.fromIterable(parseAllDocuments(source)),
    Arr.flatMap((document) =>
      Arr.appendAll(jobRunsOf(document.contents), actionRunsOf(document.contents)),
    ),
  );
