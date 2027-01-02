import { importedNames } from "@r_masseater/msch-checks/bundled-imports";
import { manifestTexts } from "@r_masseater/msch-workspace/manifest-texts";
import { isShipped } from "@r_masseater/msch-workspace/shipped-files";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { hiddenAt, packageAt, ROOT } from "#/publish-workspace/release-package.ts";
import type { Hidden, Package } from "#/publish-workspace/release-package.ts";

import type { Bundled, BundledPackages } from "./bundled-packages.ts";
import { publishedBase } from "./published-base.ts";

/** @hime5 msch.repository-packages.lookup-concurrency */
const LOOKUP_CONCURRENCY = 8;

const withPublishedBase = Effect.fn(function* withPublishedBase(pack: Package) {
  const published = yield* publishedBase(pack);
  return { ...pack, ...published } satisfies Package;
});

/** @hime5 msch.repository-packages.sources */
const SOURCES = "src";

const takenIn = Effect.fn(function* takenIn(
  listed: readonly string[],
  names: readonly string[],
  { file, directory, depends, links }: Hidden,
) {
  const imported = yield* importedNames({ root: ROOT, listed, directory }, depends);
  const linked = pipe(imported, Arr.intersection(links), Arr.intersection(names));
  return { file, imported, takesIn: [...Arr.difference(depends, names), ...linked] };
});

const bundledIn = Effect.fn(function* bundledIn(
  packages: readonly Package[],
  hidden: readonly (readonly [string, Hidden])[],
) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(ROOT);
  const names = pipe(
    packages,
    Arr.map(({ name }) => name),
  );
  const entries = yield* Effect.all(
    [
      ...pipe(
        packages,
        Arr.map((pack) =>
          Effect.map(takenIn(listed, names, pack), (taken): readonly [string, Bundled] => [
            pack.name,
            { ...taken, path: files.join(pack.directory, SOURCES), isPublic: true },
          ]),
        ),
      ),
      ...pipe(
        hidden,
        Arr.map(([name, own]) =>
          Effect.map(takenIn(listed, names, own), (taken): readonly [string, Bundled] => [
            name,
            { ...taken, path: own.directory, isPublic: false },
          ]),
        ),
      ),
    ],
    { concurrency: LOOKUP_CONCURRENCY },
  );
  return new Map(entries) satisfies BundledPackages;
});

/** @internal */
export const repositoryPackages = Effect.fn(function* repositoryPackages(
  isWanted: (pack: Package) => boolean,
) {
  const listed = yield* manifestTexts(ROOT);
  const manifests = pipe(
    listed,
    Arr.filter(({ file }) => isShipped(file)),
  );
  const found = pipe(
    manifests,
    Arr.flatMap((manifest) => Option.toArray(packageAt(manifest))),
  );
  const hidden = pipe(
    manifests,
    Arr.flatMap((manifest) => Option.toArray(hiddenAt(manifest))),
  );
  const bundled = yield* bundledIn(found, hidden);
  const wanted = pipe(found, Arr.filter(isWanted));
  const packages = yield* Effect.forEach(wanted, withPublishedBase, {
    concurrency: LOOKUP_CONCURRENCY,
  });
  return { bundled, packages };
});
