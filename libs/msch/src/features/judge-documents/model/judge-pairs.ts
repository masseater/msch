import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Order, pipe } from "effect";

import { readJudgedFile, readJudgedFiles } from "./judge-input.ts";
import type { JudgeInput } from "./judge-input.ts";
import type { JudgeRule } from "./judge-rule.ts";

/**
 * Git pathspec magic that makes a pattern match as a glob.
 * @hime5 msch.judge-pairs.glob-magic
 */
const GLOB = ":(glob)";

/** Turns file patterns of a judge rule into git glob pathspecs. */
const globsOf = (patterns: readonly string[]): readonly string[] =>
  pipe(
    patterns,
    Arr.map((pattern) => `${GLOB}${pattern}`),
  );

/**
 * Lists the files given as context next to a judged file, none for decision rules, excluding the
 * file itself.
 */
const contextNames = Effect.fn("contextNames")(function* contextNames(
  root: string,
  rule: JudgeRule,
  name: string,
) {
  if (rule.kind === "decision") {
    return [];
  }
  const files = yield* RepositoryFiles;
  const directory = files.dirname(name);
  const listed = yield* Effect.forEach(
    rule.context,
    (pattern) => files.matchingFiles(root, globsOf([files.join(directory, pattern)])),
    { concurrency: "unbounded" },
  );
  return pipe(
    listed,
    Arr.flatten,
    Arr.filter((found) => found !== name),
    Arr.dedupe,
    (names) => Arr.sort(names, Order.String),
  );
});

/** Builds the input of a judge for one file and rule, or nothing when the file cannot be read. */
const inputOf = Effect.fn("inputOf")(function* inputOf(
  root: string,
  { rule, name }: { readonly rule: JudgeRule; readonly name: string },
) {
  const target = yield* readJudgedFile(root, name);
  if (Option.isNone(target)) {
    return Option.none<JudgeInput>();
  }
  const names = yield* contextNames(root, rule, name);
  const context = yield* readJudgedFiles(root, names);
  return Option.some<JudgeInput>({ rule, target: target.value, context });
});

/** Builds the judge inputs of every file a rule covers. */
const inputsOf = Effect.fn("inputsOf")(function* inputsOf(root: string, rule: JudgeRule) {
  const files = yield* RepositoryFiles;
  const names = yield* files.matchingFiles(root, globsOf(rule.files));
  const inputs = yield* Effect.forEach(names, (name) => inputOf(root, { rule, name }), {
    concurrency: "unbounded",
  });
  return Arr.getSomes(inputs);
});

/**
 * Builds the judge inputs of every rule, pairing each judged file with its rule and context.
 * @internal
 */
export const judgeInputs = Effect.fn("judgeInputs")(function* judgeInputs(
  root: string,
  rules: readonly JudgeRule[],
) {
  const perRule = yield* Effect.forEach(rules, (rule) => inputsOf(root, rule), {
    concurrency: "unbounded",
  });
  return Arr.flatten(perRule);
});
