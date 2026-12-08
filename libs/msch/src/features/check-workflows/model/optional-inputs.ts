import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";
import { isMap, isScalar, parseDocument } from "yaml";
import type { Document, Pair } from "yaml";

import { problemsInFiles } from "#/shared/lib/scanned-files.ts";
import { problemAtIndex } from "#/shared/lib/text-position.ts";

import { scalarText } from "./yaml-nodes.ts";

/**
 * Name under which action and reusable workflow inputs that callers may leave out are reported.
 * @hime5 msch.optional-inputs.rule
 */
const RULE: RuleName = "optional-input";

/**
 * Pattern of composite action definitions under .github.
 * @hime5 msch.optional-inputs.action-file
 */
const ACTION_FILE = /^\.github\/(?:.+\/)?action\.ya?ml$/u;

/**
 * Pattern of workflow files directly under .github/workflows.
 * @hime5 msch.optional-inputs.workflow-file
 */
const WORKFLOW_FILE = /^\.github\/workflows\/[^/]+\.ya?ml$/u;

/**
 * Offset used when a declared key carries no source range.
 * @hime5 msch.optional-inputs.start
 */
const START = 0;

/** An input or secret declared by an action or reusable workflow, with its YAML pair. */
interface Declared {
  readonly kind: string;
  readonly pair: Pair;
}

/** Reads the entries of a YAML mapping at a path, or none when it is absent. */
const pairsAt = (document: Document, path: readonly string[]): readonly Pair[] =>
  pipe(
    Option.liftPredicate(document.getIn(path, true), isMap),
    Option.map(({ items }): readonly Pair[] => items),
    Option.getOrElse((): readonly Pair[] => []),
  );

/** Lists the inputs of an action, or the workflow_call inputs and secrets of a workflow. */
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

/** Tells whether a declared input or secret sets `required: true`. */
const isRequired = ({ pair }: Declared): boolean =>
  pipe(
    Option.liftPredicate(pair.value, isMap),
    Option.map((map) => map.get("required", true)),
    Option.exists((required) => isScalar(required) && required.value === true),
  );

/** Finds where the key of a declared input or secret starts in the source. */
const startOf = ({ pair }: Declared): number =>
  pipe(
    Option.liftPredicate(pair.key, isScalar),
    Option.flatMapNullishOr(({ range }) => range),
    Option.map(([start]) => start),
    Option.getOrElse(() => START),
  );

/** Explains why an input or secret must be required or removed. */
const messageOf = ({ kind, pair }: Declared): string =>
  `declares the ${kind} \`${scalarText(pair.key)}\` without \`required: true\`. Actions and reusable workflows take no optional ${kind}s: make it required and have every caller pass it, or remove it when no caller needs it.`;

/** Reports every input or secret of one YAML file that callers could leave out. */
const problemsIn = (file: string, name: string, source: string): readonly Problem[] => {
  const at = problemAtIndex(RULE)(file, source);
  return pipe(
    declaredIn(name, parseDocument(source)),
    Arr.filter((declared) => !isRequired(declared)),
    Arr.map((declared) => at(startOf(declared), messageOf(declared))),
  );
};

/**
 * Checks actions and reusable workflows so that every input and secret is required of each caller.
 * @internal
 */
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
