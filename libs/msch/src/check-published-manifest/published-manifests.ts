import { decodePackageJson } from "@r_masseater/kestrion/npm";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { manifestTexts } from "#/manifest-texts.ts";
import { scanPublishedManifests } from "#/package/index.ts";
import type { PublishedFile } from "#/package/index.ts";

import { installedChecksOf } from "./installed-checks.ts";
import { ownPeerVersionsOf } from "./own-peer-version.ts";
import { homepageProblems } from "./package-homepage.ts";
import { namingCheckerOf } from "./package-naming.ts";
import { privateDependencyProblems } from "./private-dependency.ts";

const privateNamesIn = Effect.fn(function* privateNamesIn(root: string) {
  const manifests = yield* manifestTexts(root);
  return new Set(
    pipe(
      manifests,
      Arr.flatMap(({ text }) =>
        pipe(
          decodePackageJson(text),
          Option.filter((manifest) => manifest.private === true),
          Option.flatMap((manifest) => Option.fromUndefinedOr(manifest.name)),
          Option.toArray,
        ),
      ),
    ),
  );
});

const publishedIn = Effect.fn(function* publishedIn(root: string) {
  const published: PublishedFile[] = [];
  yield* scanPublishedManifests(root, (found) => {
    published.push(found);
    return [];
  });
  return published;
});

/** @internal */
export const checkPublishedManifests = Effect.fn(function* checkPublishedManifests(root: string) {
  const files = yield* RepositoryFiles;
  const homepage = homepageProblems(files.dirname);
  const privateNames = yield* privateNamesIn(root);
  const privateDependencies = privateDependencyProblems(privateNames);
  const published = yield* publishedIn(root);
  const installedChecks = yield* installedChecksOf(published);
  const ownPeerVersions = yield* ownPeerVersionsOf(root, published);
  const named = namingCheckerOf(published);
  return yield* scanPublishedManifests(root, (found) => [
    ...named(found),
    ...homepage(found),
    ...privateDependencies(found),
    ...installedChecks(found),
    ...ownPeerVersions(found),
  ]);
});
