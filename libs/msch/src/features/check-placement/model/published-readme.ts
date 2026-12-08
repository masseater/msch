import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, Option, Result, pipe } from "effect";

import { JAPANESE } from "#/shared/config/index.ts";
import { positionOf } from "#/shared/lib/text-position.ts";
import { publishedProjects } from "#/shared/workspace/index.ts";
import type { WorkspaceProject } from "#/shared/workspace/index.ts";

import { readReadme } from "./readme-file.ts";

/** @hime5 msch.published-readme.rule Name reported for README problems of npm packages. */
const RULE: RuleName = "published-readme";

/** @hime5 msch.published-readme.read-concurrency How many package READMEs are read at once. */
const READ_CONCURRENCY = 16;

/** @hime5 msch.published-readme.message Report text for a README of an npm package that contains Japanese. */
const MESSAGE =
  "contains Japanese. This package is published to npm, so write its README in English.";

/** @hime5 msch.published-readme.missing-message Report text for an npm package that has no README. */
const MISSING_MESSAGE =
  "is missing. This package is published to npm, so give it an English README.md.";

const problemIn = Effect.fn("problemIn")(function* problemIn(
  root: string,
  { directory }: WorkspaceProject,
) {
  const readme = yield* readReadme({
    root,
    directory,
    rule: RULE,
    missingMessage: MISSING_MESSAGE,
  });
  return Result.match(readme, {
    onFailure: Option.some,
    onSuccess: ({ file, source }) =>
      pipe(
        Option.fromNullishOr(JAPANESE.exec(source)),
        Option.map((found): Problem => {
          const { line, column } = positionOf(source)(found.index);
          return { file, line, column, rule: RULE, message: MESSAGE };
        }),
      ),
  });
});

/** @internal */
export const checkPublishedReadme = Effect.fn("checkPublishedReadme")(
  function* checkPublishedReadme(root: string) {
    const projects = yield* publishedProjects(root);
    const found = yield* Effect.forEach(projects, (project) => problemIn(root, project), {
      concurrency: READ_CONCURRENCY,
    });
    return Arr.getSomes(found);
  },
);
