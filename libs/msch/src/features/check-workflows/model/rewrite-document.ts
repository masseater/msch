import { Array as Arr, Option, String as Str, pipe } from "effect";
import { isMap, isPair, isScalar, parseDocument, visit } from "yaml";
import type { Document, YAMLMap } from "yaml";

import { reportsFinish } from "./finish-jobs.ts";
import { stepEdits } from "./rewrite-steps.ts";
import { MAINTAIN_WORKFLOW, SETUP_ACTION, ACTIONS_REF, ACTIONS_USE } from "./shared-actions.ts";
import { telemetryEdit, tokenEdit } from "./step-inputs.ts";
import { applyEdits, itemsOf, scalarText, usesOf } from "./yaml-nodes.ts";
import type { Edit } from "./yaml-nodes.ts";

/**
 * Matches the ref after the at sign of a uses value, so a shared action reference can be repinned
 * to the current sha.
 * @hime5 msch.rewrite-document.after-ref
 */
const AFTER_REF = /@.*$/u;

/**
 * Result of rewriting a workflow or action file: the new text plus facts about it that later checks
 * need, such as whether it runs setup and which jobs it has.
 * @internal
 */
export interface Rewritten {
  readonly source: string;
  readonly includesSetup: boolean;
  readonly callsMaintain: boolean;
  readonly jobs: readonly string[];
}

/**
 * Workflow or action text to rewrite, together with the setup actions the repository defines
 * locally.
 * @internal
 */
export interface Original {
  readonly source: string;
  readonly localSetups: ReadonlySet<string>;
}

/** Edits that repin every uses reference to a shared action onto the current shared actions sha. */
const pinEdits = (document: Document, source: string): readonly Edit[] => {
  const found: Edit[] = [];
  visit(document, {
    Pair: (_key, pair) => {
      if (
        isPair(pair) &&
        scalarText(pair.key) === "uses" &&
        isScalar(pair.value) &&
        ACTIONS_USE.test(scalarText(pair.value))
      ) {
        pipe(
          Option.fromNullishOr(pair.value.range),
          Option.map(([start, end]) => ({
            start,
            end,
            text: pipe(source, Str.slice(start, end), Str.replace(AFTER_REF, `@${ACTIONS_REF}`)),
          })),
          Option.map((edit) => found.push(edit)),
        );
      }
    },
  });
  return found;
};

/**
 * Reads the key and value pairs of a YAML mapping at a path, empty when nothing or a non-mapping
 * sits there.
 */
const tableAt = (
  document: Document,
  path: readonly string[],
): readonly (readonly [string, unknown])[] =>
  pipe(
    Option.liftPredicate(document.getIn(path, true), isMap),
    Option.map(({ items }) =>
      pipe(
        items,
        Arr.map(({ key, value }) => [scalarText(key), value] as const),
      ),
    ),
    Option.getOrElse((): readonly (readonly [string, unknown])[] => []),
  );

/** Lists the job mappings of a workflow document. */
const jobsOf = (document: Document): readonly YAMLMap[] =>
  pipe(
    tableAt(document, ["jobs"]),
    Arr.map(([, job]) => job),
    Arr.filter(isMap),
  );

/** Lists the steps of one workflow job, empty for anything that is not a mapping. */
const stepsOf = (job: unknown): readonly unknown[] =>
  pipe(
    Option.liftPredicate(job, isMap),
    Option.map((map) => itemsOf(map.get("steps", true))),
    Option.getOrElse((): readonly unknown[] => []),
  );

/** Lists the steps of a composite action's runs section. */
const actionSteps = (document: Document): readonly unknown[] => {
  const steps: unknown = document.getIn(["runs", "steps"], true);
  return itemsOf(steps);
};

/** Gathers every step of a document, from workflow jobs and from a composite action alike. */
const allSteps = (document: Document): readonly unknown[] =>
  pipe(jobsOf(document), Arr.flatMap(stepsOf), Arr.appendAll(actionSteps(document)));

/** Tells whether any step in the document uses the shared setup action. */
const includesSetup = (document: Document): boolean =>
  pipe(
    allSteps(document),
    Arr.some((step) => pipe(usesOf(step), Str.startsWith(`${SETUP_ACTION}@`))),
  );

/** Tells whether any job calls the shared reusable workflow that maintains caches. */
const callsMaintain = (document: Document): boolean =>
  pipe(
    jobsOf(document),
    Arr.some((job) => pipe(usesOf(job), Str.startsWith(`${MAINTAIN_WORKFLOW}@`))),
  );

/** Edits that bring the token inputs of each step in line with the shared actions' conventions. */
const tokenEdits = (document: Document, source: string): readonly Edit[] =>
  pipe(allSteps(document), Arr.map(tokenEdit(source)), Arr.getSomes);

/**
 * Edits that bring the telemetry inputs of each step in line with the shared actions' conventions.
 */
const telemetryEdits = (document: Document, source: string): readonly Edit[] =>
  pipe(allSteps(document), Arr.map(telemetryEdit(source)), Arr.getSomes);

/** Names of the inputs the workflow or action declares, so step rewrites can refer to them. */
const inputNames = (document: Document): readonly string[] =>
  pipe(
    tableAt(document, ["inputs"]),
    Arr.map(([name]) => name),
  );

/**
 * Rewrites a workflow or action file to the shared actions' conventions in one pass and reports its
 * setup use, cache maintenance call and reporting jobs.
 * @internal
 */
export const rewriteDocument = ({ source, localSetups }: Original): Rewritten => {
  const document = parseDocument(source);
  const inputs = inputNames(document);
  const edits = pipe(
    [
      ...pipe(
        jobsOf(document),
        Arr.map((job) => job.get("steps", true)),
      ),
      document.getIn(["runs", "steps"], true),
    ],
    Arr.flatMap((steps) => stepEdits({ steps, source, localSetups, inputs })),
    Arr.appendAll(pinEdits(document, source)),
    Arr.appendAll(tokenEdits(document, source)),
    Arr.appendAll(telemetryEdits(document, source)),
  );
  const rewritten = applyEdits({ source, edits });
  const result = parseDocument(rewritten);
  return {
    source: rewritten,
    includesSetup: includesSetup(result),
    callsMaintain: callsMaintain(result),
    jobs: pipe(
      tableAt(result, ["jobs"]),
      Arr.filter(([, job]) => !reportsFinish(job)),
      Arr.map(([name]) => name),
    ),
  };
};
