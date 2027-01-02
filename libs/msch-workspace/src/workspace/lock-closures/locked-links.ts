import { SPECIFIER_PROTOCOL } from "@r_masseater/msch-vocabulary";
import { readWantedLockfile } from "@r_masseater/pnpm-files/pnpm";
import type { depPathsOf } from "@r_masseater/pnpm-files/pnpm";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, String as Str, pipe } from "effect";

type ResolvedDependencies = NonNullable<Parameters<typeof depPathsOf>[0]>;

/** @hime5 msch.locked-links.workspace-link */
export interface WorkspaceLink {
  readonly from: string;
  readonly to: string;
}

export const linkedPaths = (
  sections: readonly (ResolvedDependencies | undefined)[],
): readonly string[] =>
  pipe(
    sections,
    Arr.flatMap((resolved) => Rec.values(resolved ?? {})),
    Arr.filter(Str.startsWith(SPECIFIER_PROTOCOL.link)),
    Arr.map((reference) => Str.slice(SPECIFIER_PROTOCOL.link.length)(reference)),
  );

/** @internal */
export const workspaceLinks = Effect.fn(function* workspaceLinks(root: string) {
  const files = yield* RepositoryFiles;
  const lockfile = yield* readWantedLockfile(root);
  const linksOf = (id: string, paths: readonly string[]): readonly WorkspaceLink[] => {
    const from = files.relative(root, files.join(root, id));
    return pipe(
      paths,
      Arr.map((path): WorkspaceLink => ({
        from,
        to: files.relative(root, files.join(root, id, path)),
      })),
    );
  };
  return pipe(
    lockfile,
    Option.map(({ importers }) =>
      pipe(
        Rec.toEntries(importers),
        Arr.flatMap(([id, project]) =>
          linksOf(
            id,
            linkedPaths([
              project.dependencies,
              project.devDependencies,
              project.optionalDependencies,
            ]),
          ),
        ),
      ),
    ),
    Option.getOrElse((): readonly WorkspaceLink[] => []),
  );
});
