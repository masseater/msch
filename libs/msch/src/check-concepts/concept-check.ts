import { projectFactsJson, repositoryProblemsAt } from "@r_masseater/hime5";
import { captured } from "@r_masseater/node-repo/process";
import { listConfigFiles } from "@r_masseater/repo-kit/project";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect, Option, Schema } from "effect";

import { CONCEPTS_SUBCOMMAND } from "#/cli-contract.ts";
import { factsFileOf } from "#/concept-facts.ts";

const taggedError = Schema.TaggedError;

/** @internal */
export class ConceptFactsUnavailable extends taggedError<
  ConceptFactsUnavailable,
  { readonly brand: unique symbol }
>()("ConceptFactsUnavailable", { message: Schema.String }) {}

const recordAll = Effect.fn("recordAll")(function* recordAll(root: string) {
  const run = yield* captured({ command: "vp", args: ["run", CONCEPTS_SUBCOMMAND], cwd: root });
  if (!run.valid) {
    return yield* ConceptFactsUnavailable.make({
      message: `vp run ${CONCEPTS_SUBCOMMAND} failed:\n${run.output}`,
    });
  }
  return yield* Effect.void;
});

const recordedFacts = Effect.fn("recordedFacts")(function* recordedFacts(root: string) {
  const files = yield* RepositoryFiles;
  const codec = yield* projectFactsJson(root);
  const configs = yield* listConfigFiles(root);
  return yield* Effect.forEach(
    configs,
    Effect.fnUntraced(function* readFacts(config) {
      const file = factsFileOf(files.relative(root, config));
      const text = yield* files.readFile(files.join(root, file));
      if (Option.isNone(text)) {
        return yield* ConceptFactsUnavailable.make({
          message: `${file} is missing after the concept tasks`,
        });
      }
      return yield* Schema.decodeEffect(codec)(text.value).pipe(Effect.orDie);
    }),
    { concurrency: 1 },
  );
});

/** @internal */
export const checkConcepts = Effect.fn("checkConcepts")(function* checkConcepts(root: string) {
  yield* recordAll(root);
  const facts = yield* recordedFacts(root);
  return yield* repositoryProblemsAt(root, facts);
});
