import { groupOf } from "@r_masseater/node-repo/text";
import { Array as Arr, Option, Record as Rec, String as Str, pipe } from "effect";
import { isMap, isNode, isScalar, parseDocument } from "yaml";
import type { Document, Pair, YAMLMap } from "yaml";

import { SELF_REPOSITORY } from "#/shared/config/index.ts";

import { isRequiredValue, itemsOf, pairsAt, scalarText, stepsOf } from "./yaml-nodes.ts";

/** @hime5 msch.served-inputs.action-file The path of a served action file, with the action it defines. */
const ACTION_FILE = /^(?<target>\.github\/.+)\/action\.ya?ml$/u;
/** @hime5 msch.served-inputs.workflow-file The path of a served reusable workflow. */
const WORKFLOW_FILE = /^\.github\/workflows\/[^/]+\.ya?ml$/u;
/** @hime5 msch.served-inputs.pinned-use A uses reference to a shared action or workflow at a pinned commit, with its target. */
const PINNED_USE = new RegExp(String.raw`^${SELF_REPOSITORY}/(?<target>\.github/[^@\s]+)@`, "u");
/** @hime5 msch.served-inputs.local-use A uses reference to an action or workflow of the repository itself, with its target. */
const LOCAL_USE = /^(?:\.|\$)\/(?<target>\.github\/[^@\s]+)$/u;
/** @hime5 msch.served-inputs.caller-context An expression that depends on the context of the caller, whose value cannot be copied to another call. */
const CALLER_CONTEXT = /\$\{\{[^}]*\b(?:inputs|matrix|needs|steps|strategy)\./u;
/** @hime5 msch.served-inputs.single The count of distinct values at which every call agrees on an input. */
const SINGLE = 1;
const target = groupOf("target");

/** @internal */
export interface Declared {
  readonly inputs: readonly string[];
  readonly secrets: readonly string[];
}

/** @internal */
export interface Call {
  readonly target: string;
  readonly pinned: boolean;
  readonly job: boolean;
  readonly owner: YAMLMap;
  readonly uses: string;
  readonly at: number;
  readonly inputs: Readonly<Record<string, string>>;
  readonly secrets: Readonly<Record<string, string>>;
}

/** @internal */
export interface Named {
  readonly name: string;
  readonly source: string;
}

/** @internal */
export type Agreed = Readonly<Record<string, Readonly<Record<string, string>>>>;

/** @internal */
export interface Served {
  readonly declared: Declared;
  readonly values: Readonly<Record<string, string>>;
}

/** @internal */
export type Catalog = Readonly<Record<string, Served>>;

type Given = Readonly<Record<string, string>>;

/** @hime5 msch.served-inputs.nothing No input values given by any call. */
const NOTHING: Given = {};

const isRequired = ({ value }: Pair): boolean => isRequiredValue(value);

const requiredAt = (document: Document, path: readonly string[]): readonly string[] =>
  pipe(
    pairsAt(document, path),
    Arr.filter(isRequired),
    Arr.map(({ key }) => scalarText(key)),
  );

/** @internal */
export const targetOf = (name: string): Option.Option<string> =>
  pipe(
    Option.liftPredicate(name, (file) => WORKFLOW_FILE.test(file)),
    Option.orElse(() => target(ACTION_FILE.exec(name))),
  );

/** @internal */
export const declaredIn = (name: string, source: string): Option.Option<Declared> => {
  const document = parseDocument(source);
  if (!WORKFLOW_FILE.test(name)) {
    return Option.some({ inputs: requiredAt(document, ["inputs"]), secrets: [] });
  }
  return pipe(
    Option.liftPredicate(document, (parsed) => parsed.hasIn(["on", "workflow_call"])),
    Option.map((parsed) => ({
      inputs: requiredAt(parsed, ["on", "workflow_call", "inputs"]),
      secrets: requiredAt(parsed, ["on", "workflow_call", "secrets"]),
    })),
  );
};

const valueText =
  (source: string) =>
  (node: unknown): string =>
    pipe(
      Option.liftPredicate(node, isNode),
      Option.flatMapNullishOr(({ range }) => range),
      Option.map(([start, end]) => pipe(source, Str.slice(start, end), Str.trim)),
      Option.getOrElse(() => ""),
    );

const entriesOf = (source: string, pairs: readonly Pair[]): Given =>
  Rec.fromEntries(
    pipe(
      pairs,
      Arr.map(({ key, value }) => [scalarText(key), valueText(source)(value)] as const),
    ),
  );

const givenAt = (source: string, owner: YAMLMap, key: string): Given => {
  const node: unknown = owner.get(key, true);
  return pipe(
    Option.liftPredicate(node, isMap),
    Option.map(({ items }) => entriesOf(source, items)),
    Option.getOrElse(() => NOTHING),
  );
};

interface Target {
  readonly target: string;
  readonly pinned: boolean;
}

const targetOfUse = (uses: string): Option.Option<Target> =>
  pipe(
    target(PINNED_USE.exec(uses)),
    Option.map((found): Target => ({ target: found, pinned: true })),
    Option.orElse(() =>
      pipe(
        target(LOCAL_USE.exec(uses)),
        Option.map((found): Target => ({ target: found, pinned: false })),
      ),
    ),
  );

const usesStart = (owner: YAMLMap): Option.Option<number> => {
  const node: unknown = owner.get("uses", true);
  return pipe(
    Option.liftPredicate(node, isScalar),
    Option.flatMapNullishOr(({ range }) => range),
    Option.map(([start]) => start),
  );
};

const callOf =
  (source: string, job: boolean) =>
  (node: unknown): Option.Option<Call> =>
    pipe(
      Option.liftPredicate(node, isMap),
      Option.flatMap((owner) => {
        const uses = scalarText(owner.get("uses", true));
        return Option.zipWith(targetOfUse(uses), usesStart(owner), (found, at): Call => ({
          ...found,
          job,
          owner,
          uses,
          at,
          inputs: givenAt(source, owner, "with"),
          secrets: givenAt(source, owner, "secrets"),
        }));
      }),
    );

/** @internal */
export const callsIn = (source: string): readonly Call[] => {
  const document = parseDocument(source);
  const jobs = pipe(
    pairsAt(document, ["jobs"]),
    Arr.map(({ value }): unknown => value),
  );
  const actionSteps = itemsOf(document.getIn(["runs", "steps"], true));
  const steps = pipe(jobs, Arr.flatMap(stepsOf), Arr.appendAll(actionSteps));
  const jobCalls = pipe(jobs, Arr.map(callOf(source, true)), Arr.getSomes);
  const stepCalls = pipe(steps, Arr.map(callOf(source, false)), Arr.getSomes);
  return [...jobCalls, ...stepCalls];
};

const portable = (value: string): boolean => !CALLER_CONTEXT.test(value);

const agreedValue = (values: readonly string[]): Option.Option<string> => {
  const distinct = Arr.dedupe(values);
  return pipe(
    Arr.head(distinct),
    Option.filter(() => distinct.length === SINGLE),
    Option.filter(portable),
  );
};

const agreedEntry = ([name, entries]: readonly [
  string,
  readonly (readonly [string, string])[],
]): readonly (readonly [string, string])[] =>
  pipe(
    entries,
    Arr.map(([, value]) => value),
    agreedValue,
    Option.map((value) => [name, value] as const),
    Option.toArray,
  );

const agreedInputs = (calls: readonly Call[]): Given => {
  const byName = pipe(
    calls,
    Arr.flatMap(({ inputs }) => Rec.toEntries(inputs)),
    Arr.groupBy(([name]) => name),
  );
  return Rec.fromEntries(pipe(Rec.toEntries(byName), Arr.flatMap(agreedEntry)));
};

/** @internal */
export const agreedValues = (calls: readonly Call[]): Agreed =>
  pipe(
    calls,
    Arr.groupBy((call) => call.target),
    Rec.map(agreedInputs),
  );

const servedEntry =
  (values: Agreed) =>
  ({ name, source }: Named): readonly (readonly [string, Served])[] =>
    pipe(
      targetOf(name),
      Option.zipWith(
        declaredIn(name, source),
        (found, declared) =>
          [
            found,
            {
              declared,
              values: pipe(
                Rec.get(values, found),
                Option.getOrElse(() => NOTHING),
              ),
            },
          ] as const,
      ),
      Option.toArray,
    );

/** @internal */
export const catalogOf = (files: readonly Named[]): Catalog => {
  const calls = pipe(
    files,
    Arr.flatMap(({ source }) => callsIn(source)),
  );
  const entry = servedEntry(agreedValues(calls));
  const entries = pipe(files, Arr.flatMap(entry));
  return Rec.fromEntries(entries);
};

/** @internal */
export const missingOf = (call: Call, declared: Declared): Declared => ({
  inputs: pipe(
    declared.inputs,
    Arr.filter((name) => !Rec.has(call.inputs, name)),
  ),
  secrets: pipe(
    declared.secrets,
    Arr.filter((name) => call.job && !Rec.has(call.secrets, name)),
  ),
});
