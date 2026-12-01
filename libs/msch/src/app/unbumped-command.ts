import { Effect } from "effect";
import { Command } from "effect/cli";

import { checkPackageVersions } from "#/features/check-version-downgrades/index.ts";
import { sortProblems } from "#/shared/lib/problem.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";

import { failWhenAny, reportProblems } from "./output.ts";

const unbumped = Effect.fn("unbumped")(function* unbumped() {
  const files = yield* RepositoryFiles;
  const root = files.resolve(".");
  const found = yield* checkPackageVersions(root);
  const problems = sortProblems(found);
  yield* reportProblems(root, { problems, json: false });
  return yield* failWhenAny(problems.length);
});

/** @internal */
export const unbumpedCommand = Command.make("unbumped", {}, unbumped).pipe(
  Command.withDescription("Reports a changed workspace whose version is not above the base"),
);
