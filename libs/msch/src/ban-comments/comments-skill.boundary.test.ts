import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkComments } from "./comments.ts";

/** @hime5 msch.test.comments-skill.commented */
const COMMENTED = `// how long a request may wait
const TIMEOUT_MS = 5_000;

export const wait = (): Promise<void> =>
  // oxlint-disable-next-line promise/avoid-new
  new Promise((resolve) => setTimeout(resolve, TIMEOUT_MS));
`;

/** @hime5 msch.test.comments-skill.fixed */
const FIXED = `/** @hime5 acme.request.timeout-ms */
const REQUEST_TIMEOUT_MS = 5_000;

/** @internal */
export const waitForRequest = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, REQUEST_TIMEOUT_MS);
  });
`;

const findingsFor = Effect.fn("findingsFor")(function* findingsFor(source: string) {
  const files = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({ "src/request.ts": source });
  const problems = yield* checkComments(root);
  return pipe(
    sortProblems(problems),
    Arr.map(
      (problem) => `${files.relative(root, problem.file)}:${String(problem.line)} ${problem.rule}`,
    ),
  );
});

/** @hime5 msch.test.comments-skill.flags-comments-and-suppressions */
const flagsCommentsAndSuppressions = Effect.gen(function* flagsCommentsAndSuppressions() {
  const findings = yield* findingsFor(COMMENTED);

  expect(findings).toStrictEqual(["src/request.ts:1 comment", "src/request.ts:5 suppression"]);
});

/** @hime5 msch.test.comments-skill.passes-names-and-allowed-tags */
const passesNamesAndAllowedTags = Effect.gen(function* passesNamesAndAllowedTags() {
  const findings = yield* findingsFor(FIXED);

  expect(findings).toStrictEqual([]);
});

layer(fixtureLayer)("comments a msch repository allows", (it) => {
  it.effect(
    "flags an explaining comment and a comment that turns a rule off",
    () => flagsCommentsAndSuppressions,
  );

  it.effect(
    "passes a name that says it and the JSDoc tags msch allows",
    () => passesNamesAndAllowedTags,
  );
});
