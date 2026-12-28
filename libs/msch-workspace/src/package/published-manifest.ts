import { PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import type { optionalPeerNames } from "@r_masseater/kestrion";
import { decodePackageJson } from "@r_masseater/kestrion/npm";
import type { describeFinding } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Predicate, pipe } from "effect";

import { scanText } from "#/scanned-files/index.ts";

type Listed = Parameters<typeof scanText>[0][number];

type PackageJson = Parameters<typeof optionalPeerNames>[0];
type Problem = Parameters<typeof describeFinding>[0];

/** @hime5 msch.published-manifest.excluded */
const EXCLUDED: readonly string[] = [
  ":(exclude,attr:linguist-vendored)",
  ":(exclude,attr:linguist-generated)",
];

/** @hime5 msch.published-manifest.published-file */
export interface PublishedFile {
  readonly entry: Listed;
  readonly source: string;
  readonly manifest: PackageJson;
}

const isPublished = (manifest: PackageJson): boolean =>
  manifest.private !== true && Predicate.isNotUndefined(manifest.publishConfig);

export const publishedManifestOf = (source: Option.Option<string>): Option.Option<PackageJson> =>
  pipe(source, Option.flatMap(decodePackageJson), Option.filter(isPublished));

/** @internal */
export const scanPublishedManifests = Effect.fn(function* scanPublishedManifests(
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
});
