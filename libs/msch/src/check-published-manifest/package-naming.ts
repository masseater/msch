import type { describeFinding } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Option, pipe } from "effect";

import type { PublishedFile } from "#/package/index.ts";

import { directoryProblems } from "./package-directory.ts";
import { scopeProblems, sharedScope } from "./package-scope.ts";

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
