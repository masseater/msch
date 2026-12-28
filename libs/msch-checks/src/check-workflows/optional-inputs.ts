import { problemsInFiles } from "@r_masseater/msch-workspace/scanned-files";
import { problemAtIndex } from "@r_masseater/msch-workspace/text-position";
import { baseName, parent, segments } from "@r_masseater/quinvaro";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";
import { extname } from "pathe";
import { isScalar, parseDocument } from "yaml";
import type { Document, Pair } from "yaml";

import { isRequiredValue, pairsAt, scalarText } from "./yaml-nodes.ts";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.optional-inputs.rule */
const RULE: RuleName = "optional-input";

/** @hime5 msch.optional-inputs.action-file */
const ACTION_FILE_NAMES = new Set(["action.yml", "action.yaml"]);

/** @hime5 msch.optional-inputs.yaml-extensions */
const YAML_EXTENSIONS = new Set([".yml", ".yaml"]);

/** @hime5 msch.optional-inputs.start */
const START = 0;

const isActionFile = (name: string): boolean => {
  const parts = segments(name);
  return parts[START] === ".github" && ACTION_FILE_NAMES.has(baseName(name));
};

const isWorkflowFile = (name: string): boolean =>
  parent(name) === ".github/workflows" && YAML_EXTENSIONS.has(extname(name));

/** @hime5 msch.optional-inputs.declared */
interface Declared {
  readonly kind: string;
  readonly pair: Pair;
}

const declaredIn = (name: string, document: Document): readonly Declared[] => {
  if (isActionFile(name)) {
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

const isRequired = ({ pair }: Declared): boolean => isRequiredValue(pair.value);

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
export const checkOptionalInputs = Effect.fn(function* checkOptionalInputs(root: string) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const names = pipe(
    listed,
    Arr.filter((name) => isActionFile(name) || isWorkflowFile(name)),
  );
  return yield* problemsInFiles(root, names, ({ file, name, source }) =>
    problemsIn(file, name, source),
  );
});
