import { namesIn } from "@r_masseater/pnpm-files";
import { readManifest } from "@r_masseater/repo-kit/package-dependencies";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect, Option, pipe } from "effect";

/** @hime5 msch.declared-dependencies.used */
export interface UsedDependencies {
  readonly directory: string;
  readonly names: readonly string[];
}

/** @hime5 msch.declared-dependencies.workspace */
export interface DeclaringWorkspace {
  readonly directory: string;
  readonly declared: readonly string[];
}

const declaredNames = namesIn(["dependencies", "devDependencies", "optionalDependencies"]);

/** @internal */
export const workspaceAt = Effect.fn(function* workspaceAt(root: string, directory: string) {
  const files = yield* RepositoryFiles;
  const manifest = yield* readManifest(files.join(root, directory));
  const workspace: DeclaringWorkspace = {
    directory,
    declared: pipe(
      manifest,
      Option.map(declaredNames),
      Option.getOrElse((): readonly string[] => []),
    ),
  };
  return workspace;
});
