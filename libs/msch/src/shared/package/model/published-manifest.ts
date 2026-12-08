import { PACKAGE_JSON_FILE } from "@r_masseater/node-repo/kestrion";
import type { PackageJson } from "@r_masseater/node-repo/kestrion";
import { decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import type { Problem } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Predicate, pipe } from "effect";

import { scanText } from "#/shared/lib/scanned-files.ts";
import type { Listed } from "#/shared/lib/scanned-files.ts";

/**
 * Leaves out vendored and generated manifests, which the repository does not publish.
 * @hime5 msch.published-manifest.excluded
 */
const EXCLUDED: readonly string[] = [
  ":(exclude,attr:linguist-vendored)",
  ":(exclude,attr:linguist-generated)",
];

/** A published package's manifest with its file and text. */
export interface PublishedFile {
  readonly entry: Listed;
  readonly source: string;
  readonly manifest: PackageJson;
}

/** Tells whether a manifest is published: not private and with publish settings. */
const isPublished = (manifest: PackageJson): boolean =>
  manifest.private !== true && Predicate.isNotUndefined(manifest.publishConfig);

/** Reads a manifest if it is published. */
export const publishedManifestOf = (source: Option.Option<string>): Option.Option<PackageJson> =>
  pipe(source, Option.flatMap(decodePackageJson), Option.filter(isPublished));

/**
 * Runs a check on every published manifest of the repository.
 * @internal
 */
export const scanPublishedManifests = Effect.fn("scanPublishedManifests")(
  function* scanPublishedManifests(
    root: string,
    problemsIn: (found: PublishedFile) => readonly Problem[],
  ) {
    const files = yield* RepositoryFiles;
    const manifests = yield* files.matchingFiles(root, [
      `:(glob)**/${PACKAGE_JSON_FILE}`,
      ...EXCLUDED,
    ]);
    return yield* scanText(
      pipe(
        manifests,
        Arr.map((name): Listed => ({ name, file: files.join(root, name) })),
      ),
      (entry, source) =>
        pipe(
          publishedManifestOf(Option.some(source)),
          Option.map((manifest) => problemsIn({ entry, source, manifest })),
          Option.getOrElse((): readonly Problem[] => []),
        ),
    );
  },
);
