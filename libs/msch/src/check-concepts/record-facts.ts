import { openConceptWorkspace, projectFactsAt, projectFactsJson } from "@r_masseater/hime5";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect, Schema } from "effect";
import { Argument, Command } from "effect/cli";

import {
  bundledDirectoriesOf,
  publicEntryCheckIn,
  withoutDataPackageValues,
} from "#/check-public-entries/index.ts";
import { factsFileOf } from "#/concept-facts.ts";
import { runCli } from "#/runtime.ts";
import { SOURCE_CHECKS } from "#/source-checks.ts";
import manifest from "#package.json" with { type: "json" };

const recordFacts = Effect.fn(function* recordFacts(config: string) {
  const files = yield* RepositoryFiles;
  const root = files.resolve(".");
  const workspace = yield* openConceptWorkspace(root);
  const path = files.resolve(root, config);
  const directory = files.dirname(path);
  const publicEntries = yield* bundledDirectoriesOf(root, directory).pipe(
    Effect.flatMap((bundled) => publicEntryCheckIn(directory, bundled)),
  );
  const facts = yield* projectFactsAt(workspace, [...SOURCE_CHECKS, publicEntries])(path);
  const codec = yield* projectFactsJson(root);
  const text = yield* Schema.encodeEffect(codec)({
    ...facts,
    problems: withoutDataPackageValues(facts.problems),
  }).pipe(Effect.orDie);
  yield* files.writeFile(files.join(root, factsFileOf(config)), text);
}, Effect.scoped);

/** @hime5 msch.record-facts.tsconfig-argument */
const tsconfig = Argument.String("tsconfig").pipe(
  Argument.withDescription(
    "The tsconfig.json of the project to record, relative to the repository",
  ),
);

/** @hime5 msch.record-facts.record-command */
const record = Command.make("record-concepts", { tsconfig }, (input) =>
  recordFacts(input.tsconfig),
).pipe(Command.withDescription("Records the concept facts of one TypeScript project"));

/** @internal */
export const recordConcepts = (): void => {
  record.pipe(Command.run({ version: manifest.version }), runCli("msch"));
};
