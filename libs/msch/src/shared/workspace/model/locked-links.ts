import { readWantedLockfile } from "@r_masseater/node-repo/kestrion/pnpm";
import type { ResolvedDependencies } from "@r_masseater/node-repo/kestrion/pnpm";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, String as Str, pipe } from "effect";

/**
 * Prefix of a lockfile version that links a workspace instead of installing it.
 * @hime5 msch.locked-links.link
 */
const LINK = "link:";

/** A workspace that links another workspace through the lockfile. */
export interface WorkspaceLink {
  readonly from: string;
  readonly to: string;
}

/** Lists the linked paths among resolved dependencies. */
export const linkedPaths = (
  sections: readonly (ResolvedDependencies | undefined)[],
): readonly string[] =>
  pipe(
    sections,
    Arr.flatMap((resolved) => Rec.values(resolved ?? {})),
    Arr.filter(Str.startsWith(LINK)),
    Arr.map((reference) => Str.slice(LINK.length)(reference)),
  );

/**
 * Lists which workspace links which, as the lockfile records it.
 * @internal
 */
export const workspaceLinks = Effect.fn("workspaceLinks")(function* workspaceLinks(root: string) {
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
