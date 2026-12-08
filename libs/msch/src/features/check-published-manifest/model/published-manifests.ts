import { decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import type { Problem } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { manifestTexts } from "#/shared/lib/manifest-texts.ts";
import { scanPublishedManifests } from "#/shared/package/index.ts";
import type { PublishedFile } from "#/shared/package/index.ts";

import { dependencyPeerFloorProblems, installedPeersOf } from "./dependency-peer-floor.ts";
import { homepageProblems } from "./package-homepage.ts";
import { scopeProblems, sharedScope } from "./package-scope.ts";
import { privateDependencyProblems } from "./private-dependency.ts";

/** Collects the names of the private workspaces of the repository. */
const privateNamesIn = Effect.fn("privateNamesIn")(function* privateNamesIn(root: string) {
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

/** Collects the manifests of the packages the repository publishes. */
const publishedIn = Effect.fn("publishedIn")(function* publishedIn(root: string) {
  const published: PublishedFile[] = [];
  yield* scanPublishedManifests(root, (found) => {
    published.push(found);
    return [];
  });
  return published;
});

/**
 * Reports published manifests whose homepage, dependencies or peers would break an install from
 * npm.
 * @internal
 */
export const checkPublishedManifests = Effect.fn("checkPublishedManifests")(
  function* checkPublishedManifests(root: string) {
    const files = yield* RepositoryFiles;
    const homepage = homepageProblems(files.dirname);
    const privateNames = yield* privateNamesIn(root);
    const privateDependencies = privateDependencyProblems(privateNames);
    const published = yield* publishedIn(root);
    const installed = yield* installedPeersOf(published);
    const peerFloor = dependencyPeerFloorProblems(installed);
    const names = pipe(
      published,
      Arr.flatMap(({ manifest }) => Option.toArray(Option.fromUndefinedOr(manifest.name))),
    );
    const scoped = pipe(
      sharedScope(names),
      Option.map(scopeProblems),
      Option.getOrElse(() => (): readonly Problem[] => []),
    );
    return yield* scanPublishedManifests(root, (found) => [
      ...scoped(found),
      ...homepage(found),
      ...privateDependencies(found),
      ...peerFloor(found),
    ]);
  },
);
