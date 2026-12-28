import { shadcnUiOf } from "@r_masseater/msch-workspace/workspace";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option } from "effect";

type ShadcnUi = Option.Option.Value<Effect.Success<ReturnType<typeof shadcnUiOf>>>;

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.shadcn-ui-alias.rule */
const RULE: RuleName = "shadcn-ui-alias";

/** @hime5 msch.shadcn-ui-alias.first */
const FIRST = 1;

const problemOf = (directory: string, { file, alias }: ShadcnUi): Problem => ({
  file,
  line: FIRST,
  column: FIRST,
  rule: RULE,
  message: `aliases.ui "${alias}" in ${directory}/components.json does not resolve to a directory through the imports of ${directory}/package.json. shadcn lint and msch then cannot tell which files are the design-system components. Point the alias at a "#/" import, such as "#/shared/ui", and map "#/*" to "./src/*".`,
});

/** @internal */
export const shadcnAliasProblems = Effect.fn(function* shadcnAliasProblems(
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
