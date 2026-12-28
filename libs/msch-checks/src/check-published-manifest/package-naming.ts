import type { scanPublishedManifests } from "@r_masseater/msch-workspace/package";
import type { describeFinding } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Option, pipe } from "effect";

import { directoryProblems } from "./package-directory.ts";
import { scopeProblems, sharedScope } from "./package-scope.ts";

type PublishedFile = Parameters<Parameters<typeof scanPublishedManifests>[1]>[0];

type Problem = Parameters<typeof describeFinding>[0];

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
export const namingCheckerOf = (
  published: readonly PublishedFile[],
): ((found: PublishedFile) => readonly Problem[]) => {
  const scoped = scopeCheckerOf(published);
  return (found) => [...scoped(found), ...directoryProblems(found)];
};
