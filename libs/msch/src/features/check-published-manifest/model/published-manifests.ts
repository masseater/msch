import { decodePackageJson } from "@r_masseater/masseater-utils/kestrion/npm";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { scanPublishedManifests } from "#/entities/package/index.ts";
import { manifestTexts } from "#/shared/lib/manifest-texts.ts";
import type { Problem } from "#/shared/lib/problem.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";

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

/** @internal */
export const checkPublishedManifests = Effect.fn("checkPublishedManifests")(
  function* checkPublishedManifests(root: string) {
    const files = yield* RepositoryFiles;
    const homepage = homepageProblems(files.dirname);
    const privateNames = yield* privateNamesIn(root);
    const privateDependencies = privateDependencyProblems(privateNames);
    const names: string[] = [];
    yield* scanPublishedManifests(root, ({ manifest }) => {
      names.push(...Option.toArray(Option.fromUndefinedOr(manifest.name)));
      return [];
    });
    const scoped = pipe(
      sharedScope(names),
      Option.map(scopeProblems),
      Option.getOrElse(() => (): readonly Problem[] => []),
    );
    return yield* scanPublishedManifests(root, (found) => [
      ...scoped(found),
      ...homepage(found),
      ...privateDependencies(found),
    ]);
  },
);
