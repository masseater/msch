import { Array as Arr, Effect, Option, pipe } from "effect";
import { isMap, isScalar, parseDocument } from "yaml";
import type { Document, Pair } from "yaml";

import type { Problem, RuleName } from "#/shared/lib/problem.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";
import { problemsInFiles } from "#/shared/lib/scanned-files.ts";
import { problemAtIndex } from "#/shared/lib/text-position.ts";

import { scalarText } from "./yaml-nodes.ts";

const RULE: RuleName = "optional-input";
const ACTION_FILE = /^\.github\/(?:.+\/)?action\.ya?ml$/u;
const WORKFLOW_FILE = /^\.github\/workflows\/[^/]+\.ya?ml$/u;
const START = 0;

interface Declared {
  readonly kind: string;
  readonly pair: Pair;
}

const pairsAt = (document: Document, path: readonly string[]): readonly Pair[] =>
  pipe(
    Option.liftPredicate(document.getIn(path, true), isMap),
    Option.map(({ items }): readonly Pair[] => items),
    Option.getOrElse((): readonly Pair[] => []),
  );

const declaredIn = (name: string, document: Document): readonly Declared[] => {
  if (ACTION_FILE.test(name)) {
    return pipe(
      pairsAt(document, ["inputs"]),
      Arr.map((pair): Declared => ({ kind: "input", pair })),
    );
  }
  return [
    ...pipe(
      pairsAt(document, ["on", "workflow_call", "inputs"]),
      Arr.map((pair): Declared => ({ kind: "input", pair })),
    ),
    ...pipe(
      pairsAt(document, ["on", "workflow_call", "secrets"]),
      Arr.map((pair): Declared => ({ kind: "secret", pair })),
    ),
  ];
};

const isRequired = ({ pair }: Declared): boolean =>
  pipe(
    Option.liftPredicate(pair.value, isMap),
    Option.map((map) => map.get("required", true)),
    Option.exists((required) => isScalar(required) && required.value === true),
  );

const startOf = ({ pair }: Declared): number =>
  pipe(
    Option.liftPredicate(pair.key, isScalar),
    Option.flatMapNullishOr(({ range }) => range),
    Option.map(([start]) => start),
    Option.getOrElse(() => START),
  );

const messageOf = ({ kind, pair }: Declared): string =>
  `declares the ${kind} \`${scalarText(pair.key)}\` without \`required: true\`. Actions and reusable workflows take no optional ${kind}s: make it required and have every caller pass it, or remove it when no caller needs it.`;

const problemsIn = (file: string, name: string, source: string): readonly Problem[] => {
  const at = problemAtIndex(RULE)(file, source);
  return pipe(
    declaredIn(name, parseDocument(source)),
    Arr.filter((declared) => !isRequired(declared)),
    Arr.map((declared) => at(startOf(declared), messageOf(declared))),
  );
};

/** @internal */
export const checkOptionalInputs = Effect.fn("checkOptionalInputs")(function* checkOptionalInputs(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const names = pipe(
    listed,
    Arr.filter((name) => ACTION_FILE.test(name) || WORKFLOW_FILE.test(name)),
  );
  return yield* problemsInFiles(root, names, ({ file, name, source }) =>
    problemsIn(file, name, source),
  );
});
