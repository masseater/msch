import { baseName, parent } from "@r_masseater/quinvaro";
import { Array as Arr, Option, Record as Rec, String as Str, pipe } from "effect";
import { extname } from "pathe";
import { isMap, isNode, isScalar, parseDocument } from "yaml";
import type { Document, Pair, YAMLMap } from "yaml";

import { hasCallerContext } from "./caller-context.ts";
import { ACTIONS_REPOSITORY } from "./shared-actions.ts";
import { isRequiredValue, itemsOf, pairsAt, scalarText, stepsOf } from "./yaml-nodes.ts";

/** @hime5 msch.served-inputs.action-file */
const ACTION_FILE_NAMES = new Set(["action.yml", "action.yaml"]);
/** @hime5 msch.served-inputs.workflow-file */
const YAML_EXTENSIONS = new Set([".yml", ".yaml"]);
/** @hime5 msch.served-inputs.pinned-use */
const PINNED_PREFIX = `${ACTIONS_REPOSITORY}/.github/`;
/** @hime5 msch.served-inputs.local-use */
const LOCAL_PREFIXES: readonly string[] = ["./.github/", "$/.github/"];
/** @hime5 msch.served-inputs.single */
const SINGLE = 1;
/** @hime5 msch.served-inputs.start */
const START = 0;

const isWorkflowFile = (name: string): boolean =>
  parent(name) === ".github/workflows" && YAML_EXTENSIONS.has(extname(name));

const actionTargetOf = (name: string): Option.Option<string> => {
  if (!ACTION_FILE_NAMES.has(baseName(name))) {
    return Option.none();
  }
  const dir = parent(name);
  if (Str.startsWith(".github/")(dir) && dir.length > ".github/".length) {
    return Option.some(dir);
  }
  return Option.none();
};

const hasWhitespace = (text: string): boolean =>
  Str.includes(" ")(text) ||
  Str.includes("\t")(text) ||
  Str.includes("\n")(text) ||
  Str.includes("\r")(text);

const pinnedTargetOf = (uses: string): Option.Option<string> => {
  if (!Str.startsWith(PINNED_PREFIX)(uses)) {
    return Option.none();
  }
  const rest = Str.slice(ACTIONS_REPOSITORY.length + "/".length)(uses);
  return pipe(
    rest,
    Str.indexOf("@"),
    Option.filter((at) => at > ".github/".length),
    Option.map((at) => Str.slice(START, at)(rest)),
    Option.filter((target) => !hasWhitespace(target)),
  );
};

const localTargetOf = (uses: string): Option.Option<string> =>
  pipe(
    LOCAL_PREFIXES,
    Arr.findFirst((prefix) => Str.startsWith(prefix)(uses)),
    Option.map(() => Str.slice("./".length)(uses)),
    Option.filter(
      (target) =>
        target.length > ".github/".length && !Str.includes("@")(target) && !hasWhitespace(target),
    ),
  );

/**
 * @hime5 msch.served-inputs.declared
 * @internal
 */
export interface Declared {
  readonly inputs: readonly string[];
  readonly secrets: readonly string[];
}

/**
 * @hime5 msch.served-inputs.call
 * @internal
 */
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

/**
 * @hime5 msch.served-inputs.named
 * @internal
 */
export interface Named {
  readonly name: string;
  readonly source: string;
}

/**
 * @hime5 msch.served-inputs.agreed
 * @internal
 */
export type Agreed = Readonly<Record<string, Readonly<Record<string, string>>>>;

/**
 * @hime5 msch.served-inputs.served
 * @internal
 */
export interface Served {
  readonly declared: Declared;
  readonly values: Readonly<Record<string, string>>;
}

/**
 * @hime5 msch.served-inputs.catalog
 * @internal
 */
export type Catalog = Readonly<Record<string, Served>>;

/** @hime5 msch.served-inputs.given */
type Given = Readonly<Record<string, string>>;

/** @hime5 msch.served-inputs.nothing */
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
    Option.liftPredicate(name, isWorkflowFile),
    Option.orElse(() => actionTargetOf(name)),
  );

/** @internal */
export const declaredIn = (name: string, source: string): Option.Option<Declared> => {
  const document = parseDocument(source);
  if (!isWorkflowFile(name)) {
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

/** @hime5 msch.served-inputs.target */
interface Target {
  readonly target: string;
  readonly pinned: boolean;
}

const targetOfUse = (uses: string): Option.Option<Target> =>
  pipe(
    pinnedTargetOf(uses),
    Option.map((found): Target => ({ target: found, pinned: true })),
    Option.orElse(() =>
      pipe(
        localTargetOf(uses),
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

const portable = (value: string): boolean => !hasCallerContext(value);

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

/** @internal */
export const undeclaredOf = (call: Call, declared: Declared): readonly string[] =>
  pipe(
    Rec.keys(call.inputs),
    Arr.filter((name) => !pipe(declared.inputs, Arr.contains(name))),
  );
