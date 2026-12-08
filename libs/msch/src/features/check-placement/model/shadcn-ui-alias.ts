import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option } from "effect";

import { shadcnUiOf } from "#/shared/workspace/index.ts";
import type { ShadcnUi } from "#/shared/workspace/index.ts";

/**
 * Rule reported when the shadcn ui alias does not reach a directory.
 * @hime5 msch.shadcn-ui-alias.rule
 */
const RULE: RuleName = "shadcn-ui-alias";

/**
 * First line and column, where the components.json problem is reported.
 * @hime5 msch.shadcn-ui-alias.first
 */
const FIRST = 1;

/**
 * Explains that the shadcn ui alias does not resolve through package imports and how to point it at
 * a "#/" import.
 */
const problemOf = (directory: string, { file, alias }: ShadcnUi): Problem => ({
  file,
  line: FIRST,
  column: FIRST,
  rule: RULE,
  message: `aliases.ui "${alias}" in ${directory}/components.json does not resolve to a directory through the imports of ${directory}/package.json. shadcn lint and msch then cannot tell which files are the design-system components. Point the alias at a "#/" import, such as "#/shared/ui", and map "#/*" to "./src/*".`,
});

/**
 * Reports a workspace whose shadcn ui alias does not resolve to a directory, since checks then
 * cannot find the design-system components.
 * @internal
 */
export const shadcnAliasProblems = Effect.fn("shadcnAliasProblems")(function* shadcnAliasProblems(
  root: string,
  directory: string,
) {
  const files = yield* RepositoryFiles;
  const found = yield* shadcnUiOf(root, directory);
  if (Option.isNone(found)) {
    return Arr.empty<Problem>();
  }
  const resolved = yield* Option.match(found.value.target, {
    onNone: () => Effect.succeed(false),
    onSome: (target) =>
      files
        .isDirectory(files.join(root, directory, target))
        .pipe(Effect.map(Option.getOrElse(() => false))),
  });
  if (resolved) {
    return Arr.empty<Problem>();
  }
  return [problemOf(directory, found.value)];
});
