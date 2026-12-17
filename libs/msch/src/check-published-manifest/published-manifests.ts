import { decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import type { Problem } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { manifestTexts } from "#/manifest-texts.ts";
import { scanPublishedManifests } from "#/package/index.ts";
import type { PublishedFile } from "#/package/index.ts";

import { installedChecksOf } from "./installed-checks.ts";
import { homepageProblems } from "./package-homepage.ts";
import { scopeProblems, sharedScope } from "./package-scope.ts";
import { privateDependencyProblems } from "./private-dependency.ts";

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

const publishedIn = Effect.fn("publishedIn")(function* publishedIn(root: string) {
  const published: PublishedFile[] = [];
  yield* scanPublishedManifests(root, (found) => {
    published.push(found);
    return [];
  });
  return published;
});

const scopeCheckerOf = (
  published: readonly PublishedFile[],
): ((found: PublishedFile) => readonly Problem[]) =>
  pipe(
    published,
    Arr.flatMap(({ manifest }) => Option.toArray(Option.fromUndefinedOr(manifest.name))),
    sharedScope,
    Option.map(scopeProblems),
    Option.getOrElse(() => (): readonly Problem[] => []),
  );

/** @internal */
export const checkPublishedManifests = Effect.fn("checkPublishedManifests")(
  function* checkPublishedManifests(root: string) {
    const files = yield* RepositoryFiles;
    const homepage = homepageProblems(files.dirname);
    const privateNames = yield* privateNamesIn(root);
    const privateDependencies = privateDependencyProblems(privateNames);
    const published = yield* publishedIn(root);
    const installedChecks = yield* installedChecksOf(published);
    const scoped = scopeCheckerOf(published);
    return yield* scanPublishedManifests(root, (found) => [
      ...scoped(found),
      ...homepage(found),
      ...privateDependencies(found),
      ...installedChecks(found),
    ]);
  },
);
