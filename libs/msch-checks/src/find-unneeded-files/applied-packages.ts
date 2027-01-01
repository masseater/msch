import { SELF_NAME } from "@r_masseater/msch-vocabulary";
import { scopeOfName } from "@r_masseater/msch-workspace/registries";
import { workspaceDirectories } from "@r_masseater/msch-workspace/workspace";
import { binEntriesOf, namesIn } from "@r_masseater/pnpm-files";
import type { optionalPeerNames } from "@r_masseater/pnpm-files";
import { installedManifest, readManifest } from "@r_masseater/repo-kit/package-dependencies";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, String as Str, pipe } from "effect";

import { appliedUses } from "./applied-sources.ts";
import { DEPENDENCY_FIELDS } from "./applied-uses.ts";
import type { AppliedPackage } from "./applied-uses.ts";

type PackageJson = Parameters<typeof optionalPeerNames>[0];

/** @hime5 msch.applied-packages.scope */
const SCOPE = Option.getOrElse(scopeOfName(SELF_NAME), () => SELF_NAME);

/** @hime5 msch.applied-packages.plugin-keywords */
const PLUGIN_KEYWORDS = ["oxlint-plugin", "textlint-rule"] as const;

/** @hime5 msch.applied-packages.tool-keywords */
const TOOL_KEYWORDS = ["lint", "vite-plus"] as const;

const hasKeywordOf =
  (known: readonly string[]) =>
  (keywords: readonly string[]): boolean =>
    Arr.isReadonlyArrayNonEmpty(Arr.intersection(keywords, known));

const isPlugin = hasKeywordOf(PLUGIN_KEYWORDS);

const isTool = hasKeywordOf(TOOL_KEYWORDS);

/** @internal */
export const isApplied = ({
  bins,
  keywords,
}: {
  readonly bins: readonly string[];
  readonly keywords: readonly string[];
}): boolean => isPlugin(keywords) || (Arr.isReadonlyArrayNonEmpty(bins) && isTool(keywords));

const declaredNames = (manifest: PackageJson): readonly string[] =>
  namesIn(manifest, DEPENDENCY_FIELDS);

const installedPackage = Effect.fn(function* installedPackage(name: string) {
  const manifest = yield* installedManifest(name, import.meta.url);
  return pipe(
    manifest,
    Option.map((found) => ({
      name,
      bins: pipe(
        binEntriesOf({ ...found, name }),
        Arr.map(([command]) => command),
      ),
      keywords: found.keywords ?? [],
    })),
    Option.filter(isApplied),
    Option.map(({ name: applied, bins }): AppliedPackage => ({ name: applied, bins })),
  );
});

const appliedByMsch = Effect.fn(function* appliedByMsch() {
  const manifest = yield* installedManifest(SELF_NAME, import.meta.url);
  const names = pipe(
    manifest,
    Option.map(({ dependencies, peerDependencies }) => [
      ...Rec.keys(dependencies ?? {}),
      ...Rec.keys(peerDependencies ?? {}),
    ]),
    Option.getOrElse((): readonly string[] => []),
    Arr.filter(Str.startsWith(SCOPE)),
  );
  const found = yield* Effect.forEach(names, installedPackage, { concurrency: 1 });
  return Arr.getSomes(found);
});

const consumersIn = Effect.fn(function* consumersIn(root: string, directories: readonly string[]) {
  const files = yield* RepositoryFiles;
  return yield* pipe(
    directories,
    Effect.filter((directory) =>
      readManifest(files.join(root, directory)).pipe(
        Effect.map(
          Option.exists(
            (manifest) =>
              manifest.name !== SELF_NAME && Arr.contains(declaredNames(manifest), SELF_NAME),
          ),
        ),
      ),
    ),
  );
});

/** @internal */
export const appliedPackageProblems = Effect.fn(function* appliedPackageProblems(
  root: string,
  applied: readonly AppliedPackage[],
) {
  if (!Arr.isReadonlyArrayNonEmpty(applied)) {
    return [];
  }
  const workspaces = yield* workspaceDirectories(root);
  const directories = ["", ...workspaces];
  const consumers = yield* consumersIn(root, directories);
  return yield* appliedUses({ root, applied, directories, consumers });
});

/** @internal */
export const checkAppliedPackages = Effect.fn(function* checkAppliedPackages(root: string) {
  const applied = yield* appliedByMsch();
  return yield* appliedPackageProblems(root, applied);
});
