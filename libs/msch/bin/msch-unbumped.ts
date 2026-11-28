#!/usr/bin/env node
import { Effect } from "effect";

import { failWhenAny, writeProblems } from "#/app/output.ts";
import { runCli } from "#/app/runtime.ts";
import { checkPackageVersions } from "#/features/check-version-downgrades/index.ts";
import { sortProblems } from "#/shared/lib/problem.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";

const unbumped = Effect.gen(function* unbumped() {
  const files = yield* RepositoryFiles;
  const root = files.resolve(".");
  const found = yield* checkPackageVersions(root);
  const problems = sortProblems(found);
  yield* writeProblems(root)(problems);
  return yield* failWhenAny(problems.length);
});

runCli("msch-unbumped")(unbumped);
