import { binEntriesOf, namesIn } from "@r_masseater/node-repo/kestrion";
import type { PackageJson } from "@r_masseater/node-repo/kestrion";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, String as Str, pipe } from "effect";

import { SELF_NAME } from "#/config/index.ts";
import { installedManifest, readManifest } from "#/package/index.ts";
import { scopeOfName } from "#/registries.ts";
import { workspaceDirectories } from "#/workspace/index.ts";

import { appliedUses } from "./applied-sources.ts";
import { DEPENDENCY_FIELDS } from "./applied-uses.ts";
import type { AppliedPackage } from "./applied-uses.ts";

/** @hime5 msch.applied-packages.scope */
const SCOPE = Option.getOrElse(scopeOfName(SELF_NAME), () => SELF_NAME);

/** @hime5 msch.applied-packages.plugin-keywords */
const PLUGIN_KEYWORDS = ["oxlint-plugin", "textlint-rule"] as const;

/** @hime5 msch.applied-packages.consumer-libraries */
const CONSUMER_LIBRARIES = ["@r_masseater/agent-effect-plugins"] as const;

/** @internal */
export const isApplied = ({
  name,
  bins,
  keywords,
}: {
  readonly name: string;
  readonly bins: readonly string[];
  readonly keywords: readonly string[];
}): boolean =>
  !Arr.contains(CONSUMER_LIBRARIES, name) &&
  (Arr.isReadonlyArrayNonEmpty(bins) ||
    pipe(
      keywords,
      Arr.some((keyword) => Arr.contains(PLUGIN_KEYWORDS, keyword)),
    ));

const declaredNames = (manifest: PackageJson): readonly string[] =>
  namesIn(manifest, DEPENDENCY_FIELDS);

const installedPackage = Effect.fn("installedPackage")(function* installedPackage(name: string) {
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

const appliedByMsch = Effect.fn("appliedByMsch")(function* appliedByMsch() {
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

const consumersIn = Effect.fn("consumersIn")(function* consumersIn(
  root: string,
  directories: readonly string[],
) {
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
export const appliedPackageProblems = Effect.fn("appliedPackageProblems")(
  function* appliedPackageProblems(root: string, applied: readonly AppliedPackage[]) {
    if (!Arr.isReadonlyArrayNonEmpty(applied)) {
      return [];
    }
    const workspaces = yield* workspaceDirectories(root);
    const directories = ["", ...workspaces];
    const consumers = yield* consumersIn(root, directories);
    return yield* appliedUses({ root, applied, directories, consumers });
  },
);

/** @internal */
export const checkAppliedPackages = Effect.fn("checkAppliedPackages")(
  function* checkAppliedPackages(root: string) {
    const applied = yield* appliedByMsch();
    return yield* appliedPackageProblems(root, applied);
  },
);
