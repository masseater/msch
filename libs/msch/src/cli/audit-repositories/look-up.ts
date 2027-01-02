import { PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import { checkUnpublished } from "@r_masseater/msch-checks/check-published-versions";
import { checkReferences } from "@r_masseater/msch-checks/check-references";
import { checkMetExits } from "@r_masseater/msch-checks/check-upstream-exits";
import { checkUndecidedUpstreams } from "@r_masseater/msch-checks/check-upstream-updates";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { describeFinding } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect } from "effect";

type Problem = Parameters<typeof describeFinding>[0];

/** @hime5 msch.look-up.rule */
const RULE: Problem["rule"] = "failed-lookup";

const orProblem =
  (file: string, name: string) =>
  <Failure, Requirements>(
    lookup: Effect.Effect<readonly Problem[], Failure, Requirements>,
  ): Effect.Effect<readonly Problem[], never, Requirements> =>
    lookup.pipe(
      Effect.match({
        onFailure: (failure) => [
          problemInFile(RULE)(file, `The lookup of ${name} failed: ${String(failure)}`),
        ],
        onSuccess: (found) => found,
      }),
    );

/** @internal */
export const lookUp = Effect.fn(function* lookUp(root: string) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, PACKAGE_JSON_FILE);
  const found = yield* Effect.all(
    [
      checkMetExits(root),
      checkUndecidedUpstreams(root),
      checkReferences(root).pipe(orProblem(file, "links between repositories")),
      checkUnpublished(root, "landed").pipe(orProblem(file, "versions missing on npm")),
    ],
    { concurrency: "unbounded" },
  );
  return Arr.flatten(found);
});
