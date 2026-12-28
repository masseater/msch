import { YAML_EXTENSIONS } from "@r_masseater/msch-vocabulary";
import { Array as Arr, Option, Predicate, pipe } from "effect";
import type { Range } from "yaml";
import { isMap, isScalar, isSeq, parseAllDocuments } from "yaml";

import { expandedMapPairs, yamlResolver } from "#/yaml-tree/index.ts";
import type { YamlResolver } from "#/yaml-tree/index.ts";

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

const mapField = (resolve: YamlResolver, node: unknown, key: string): Option.Option<unknown> =>
  pipe(
    expandedMapPairs(resolve, node),
    Arr.findFirst((pair) => {
      const resolvedKey = resolve(pair.key);
      return isScalar(resolvedKey) && resolvedKey.value === key;
    }),
    Option.map((pair) => resolve(pair.value)),
  );

const runScriptOfStep = (resolve: YamlResolver, step: unknown): readonly RunScript[] =>
  pipe(
    mapField(resolve, step, RUN_KEY),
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

const stepsRunsOf = (resolve: YamlResolver, owner: unknown): readonly RunScript[] =>
  pipe(
    mapField(resolve, owner, STEPS_KEY),
    Option.filter(isSeq),
    Option.map((seq) =>
      pipe(
        seq.items,
        Arr.flatMap((item) => runScriptOfStep(resolve, item)),
      ),
    ),
    Option.getOrElse((): readonly RunScript[] => []),
  );

const jobRunsOf = (resolve: YamlResolver, contents: unknown): readonly RunScript[] =>
  pipe(
    mapField(resolve, contents, JOBS_KEY),
    Option.filter(isMap),
    Option.map((jobs) =>
      pipe(
        expandedMapPairs(resolve, jobs),
        Arr.flatMap((pair) => stepsRunsOf(resolve, pair.value)),
      ),
    ),
    Option.getOrElse((): readonly RunScript[] => []),
  );

const actionRunsOf = (resolve: YamlResolver, contents: unknown): readonly RunScript[] =>
  pipe(
    mapField(resolve, contents, RUNS_KEY),
    Option.map((runs) => stepsRunsOf(resolve, runs)),
    Option.getOrElse(() => []),
  );

export const runScriptsOf = (source: string): readonly RunScript[] =>
  pipe(
    Arr.fromIterable(parseAllDocuments(source, { merge: true })),
    Arr.flatMap((document) => {
      const resolve = yamlResolver(document);
      return Arr.appendAll(
        jobRunsOf(resolve, document.contents),
        actionRunsOf(resolve, document.contents),
      );
    }),
  );
