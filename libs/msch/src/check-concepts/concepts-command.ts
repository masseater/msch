import { projectFactsAt, projectFactsJson } from "@r_masseater/hime5";
import { openWorkspace } from "@r_masseater/repo-kit/project";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect, Schema } from "effect";
import { Argument, Command } from "effect/cli";

import { CONCEPTS_SUBCOMMAND } from "#/cli-contract.ts";
import { factsFileOf } from "#/concept-facts.ts";
import { SOURCE_CHECKS } from "#/source-checks.ts";

const recordFacts = Effect.fn("recordFacts")(function* recordFacts(input: {
  readonly config: string;
}) {
  const files = yield* RepositoryFiles;
  const root = files.resolve(".");
  const workspace = yield* openWorkspace(root);
  const facts = yield* projectFactsAt(workspace, SOURCE_CHECKS)(files.resolve(root, input.config));
  const codec = yield* projectFactsJson(root);
  const text = yield* Schema.encodeEffect(codec)(facts).pipe(Effect.orDie);
  yield* files.writeFile(files.join(root, factsFileOf(input.config)), text);
}, Effect.scoped);

/**
 * @hime5 msch.concepts-command.command
 * @internal
 */
export const conceptsCommand = Command.make(
  CONCEPTS_SUBCOMMAND,
  {
    config: Argument.String("config").pipe(
      Argument.withDescription("The tsconfig.json whose concept facts to record"),
    ),
  },
  recordFacts,
).pipe(
  Command.withDescription(
    "Records the concept facts of one TypeScript project, which msch judges across the whole repository",
  ),
);
