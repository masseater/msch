import { JAPANESE } from "@r_masseater/msch-vocabulary";
import { positionOf } from "@r_masseater/msch-workspace/text-position";
import type { workspaceProjects } from "@r_masseater/msch-workspace/workspace";
import { publishedProjects } from "@r_masseater/msch-workspace/workspace";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, Option, Result, pipe } from "effect";

import { readReadme } from "./readme-file.ts";

type WorkspaceProject = Effect.Success<ReturnType<typeof workspaceProjects>>[number];

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.published-readme.rule */
const RULE: RuleName = "published-readme";

/** @hime5 msch.published-readme.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.published-readme.message */
const MESSAGE =
  "contains Japanese. This package is published to npm, so write its README in English.";

/** @hime5 msch.published-readme.missing-message */
const MISSING_MESSAGE =
  "is missing. This package is published to npm, so give it an English README.md.";

const problemIn = Effect.fn(function* problemIn(root: string, { directory }: WorkspaceProject) {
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
export const checkPublishedReadme = Effect.fn(function* checkPublishedReadme(root: string) {
  const projects = yield* publishedProjects(root);
  const found = yield* Effect.forEach(projects, (project) => problemIn(root, project), {
    concurrency: READ_CONCURRENCY,
  });
  return Arr.getSomes(found);
});
