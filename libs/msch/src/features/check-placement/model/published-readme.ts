import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, Option, Result, pipe } from "effect";

import { JAPANESE } from "#/shared/config/index.ts";
import { positionOf } from "#/shared/lib/text-position.ts";
import { publishedProjects } from "#/shared/workspace/index.ts";
import type { WorkspaceProject } from "#/shared/workspace/index.ts";

import { readReadme } from "./readme-file.ts";

/**
 * Name reported for README problems of npm packages.
 * @hime5 msch.published-readme.rule
 */
const RULE: RuleName = "published-readme";

/**
 * How many package READMEs are read at once.
 * @hime5 msch.published-readme.read-concurrency
 */
const READ_CONCURRENCY = 16;

/**
 * Report text for a README of an npm package that contains Japanese.
 * @hime5 msch.published-readme.message
 */
const MESSAGE =
  "contains Japanese. This package is published to npm, so write its README in English.";

/**
 * Report text for an npm package that has no README.
 * @hime5 msch.published-readme.missing-message
 */
const MISSING_MESSAGE =
  "is missing. This package is published to npm, so give it an English README.md.";

/** Gives the problem with one package's README, if it is missing or contains Japanese. */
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

/**
 * Requires each npm package to ship an English README.
 * @internal
 */
export const checkPublishedReadme = Effect.fn("checkPublishedReadme")(
  function* checkPublishedReadme(root: string) {
    const projects = yield* publishedProjects(root);
    const found = yield* Effect.forEach(projects, (project) => problemIn(root, project), {
      concurrency: READ_CONCURRENCY,
    });
    return Arr.getSomes(found);
  },
);
