import { Array as Arr, Option, String as Str, pipe } from "effect";
import { isMap, isPair, isScalar, parseDocument, visit } from "yaml";
import type { Document, YAMLMap } from "yaml";

import { reportsFinish } from "./finish-jobs.ts";
import { jobEdits } from "./job-edits.ts";
import { stepEdits } from "./rewrite-steps.ts";
import type { SetupDefaults } from "./rewrite-steps.ts";
import { MAINTAIN_WORKFLOW, SETUP_ACTION, ACTIONS_REF, isActionsUse } from "./shared-actions.ts";
import { telemetryEdit, tokenEdit } from "./step-inputs.ts";
import { applyEdits, itemsOf, scalarText, stepsOf, usesOf } from "./yaml-nodes.ts";
import type { Edit } from "./yaml-nodes.ts";

/** @hime5 msch.rewrite-document.start */
const START = 0;

const repin = (raw: string): string =>
  pipe(
    raw,
    Str.indexOf("@"),
    Option.match({
      onNone: () => raw,
      onSome: (at) => `${Str.slice(START, at)(raw)}@${ACTIONS_REF}`,
    }),
  );

/**
 * @hime5 msch.rewrite-document.rewritten
 * @internal
 */
export interface Rewritten {
  readonly source: string;
  readonly includesSetup: boolean;
  readonly callsMaintain: boolean;
  readonly jobs: readonly string[];
}

/**
 * @hime5 msch.rewrite-document.original
 * @internal
 */
export interface Original {
  readonly source: string;
  readonly localSetups: ReadonlySet<string>;
  readonly setupDefaults?: SetupDefaults;
}

const pinEdits = (document: Document, source: string): readonly Edit[] => {
  const found: Edit[] = [];
  visit(document, {
    Pair: (_key, pair) => {
      if (
        isPair(pair) &&
        scalarText(pair.key) === "uses" &&
        isScalar(pair.value) &&
        isActionsUse(scalarText(pair.value))
      ) {
        pipe(
          Option.fromNullishOr(pair.value.range),
          Option.map(([start, end]) => ({
            start,
            end,
            text: repin(Str.slice(start, end)(source)),
          })),
          Option.map((edit) => found.push(edit)),
        );
      }
    },
  });
  return found;
};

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

const jobsOf = (document: Document): readonly YAMLMap[] =>
  pipe(
    tableAt(document, ["jobs"]),
    Arr.map(([, job]) => job),
    Arr.filter(isMap),
  );

const actionSteps = (document: Document): readonly unknown[] => {
  const steps: unknown = document.getIn(["runs", "steps"], true);
  return itemsOf(steps);
};

const allSteps = (document: Document): readonly unknown[] =>
  pipe(jobsOf(document), Arr.flatMap(stepsOf), Arr.appendAll(actionSteps(document)));

const includesSetup = (document: Document): boolean =>
  pipe(
    allSteps(document),
    Arr.some((step) => pipe(usesOf(step), Str.startsWith(`${SETUP_ACTION}@`))),
  );

const callsMaintain = (document: Document): boolean =>
  pipe(
    jobsOf(document),
    Arr.some((job) => pipe(usesOf(job), Str.startsWith(`${MAINTAIN_WORKFLOW}@`))),
  );

const tokenEdits = (document: Document, source: string): readonly Edit[] =>
  pipe(allSteps(document), Arr.map(tokenEdit(source)), Arr.getSomes);

const telemetryEdits = (document: Document): readonly Edit[] =>
  pipe(allSteps(document), Arr.map(telemetryEdit), Arr.getSomes);

const inputNames = (document: Document): readonly string[] =>
  pipe(
    tableAt(document, ["inputs"]),
    Arr.map(([name]) => name),
  );

/** @internal */
export const rewriteDocument = ({
  source,
  localSetups,
  setupDefaults = new Map(),
}: Original): Rewritten => {
  const document = parseDocument(source);
  const inputs = inputNames(document);
  const conditionsAndPermissions = pipe(jobsOf(document), Arr.flatMap(jobEdits(source)));
  const edits = pipe(
    [
      ...pipe(
        jobsOf(document),
        Arr.map((job) => job.get("steps", true)),
      ),
      document.getIn(["runs", "steps"], true),
    ],
    Arr.flatMap((steps) => stepEdits({ steps, source, localSetups, setupDefaults, inputs })),
    Arr.appendAll(pinEdits(document, source)),
    Arr.appendAll(tokenEdits(document, source)),
    Arr.appendAll(telemetryEdits(document)),
    Arr.appendAll(conditionsAndPermissions),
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

const defaultOf = (input: unknown): Option.Option<string> =>
  pipe(
    Option.liftPredicate(input, isMap),
    Option.map((declared) => declared.get("default", true)),
    Option.filter(isScalar),
    Option.map(({ value }) => `"${String(value)}"`),
  );

const declaredInputs = (source: string): YAMLMap["items"] =>
  pipe(
    Option.liftPredicate(parseDocument(source).get("inputs", true), isMap),
    Option.map(({ items }) => items),
    Option.getOrElse((): YAMLMap["items"] => []),
  );

const defaultEntry = ({
  key,
  value,
}: YAMLMap["items"][number]): readonly (readonly [string, string])[] =>
  pipe(
    Option.liftPredicate(key, isScalar),
    Option.zipWith(defaultOf(value), (name, fallback) => [String(name.value), fallback] as const),
    Option.toArray,
  );

const declaredDefaults = (source: string): ReadonlyMap<string, string> =>
  new Map(pipe(declaredInputs(source), Arr.flatMap(defaultEntry)));

/** @internal */
export const setupDefaultsOf = (
  actions: readonly { readonly name: string; readonly source: string }[],
  localSetups: ReadonlySet<string>,
): SetupDefaults =>
  new Map(
    pipe(
      actions,
      Arr.filter(({ name }) => localSetups.has(name)),
      Arr.map(({ name, source }) => [name, declaredDefaults(source)] as const),
    ),
  );
