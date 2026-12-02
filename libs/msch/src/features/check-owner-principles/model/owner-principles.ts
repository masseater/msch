import { Array as Arr, Effect, Option, pipe } from "effect";

import { baseRevision } from "#/shared/lib/base-revision.ts";
import { branchCarries } from "#/shared/lib/branch-trailer.ts";
import type { Problem, RuleName } from "#/shared/lib/problem.ts";
import { problemInFile } from "#/shared/lib/problem.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";

const RULE: RuleName = "owner-principle-changed";
const PRINCIPLE_FILE =
  /(?:^|\/)(?:skills\/principle-[^/]+\/|plugins\/[^/]+-principles\/|PRINCIPLE\.md$)/u;
const TRAILER = /^Owner-Said:[ \t]*\S/mu;

const MESSAGE =
  'changes a principle. Only the owner changes a principle: change it in a session the owner opened with /do-principle, and add the trailer "Owner-Said: <the owner\'s words>" to a commit of the branch. When you only found a fact at odds with the principle, record it as a lesson instead.';

/** @internal */
export const checkOwnerPrinciples = Effect.fn("checkOwnerPrinciples")(
  function* checkOwnerPrinciples(root: string) {
    const files = yield* RepositoryFiles;
    const base = yield* baseRevision(root);
    if (Option.isNone(base)) {
      return [];
    }
    const all = yield* files.changedFiles(root, base.value);
    const changed = pipe(
      all,
      Arr.filter((name) => PRINCIPLE_FILE.test(name)),
    );
    if (
      !Arr.isReadonlyArrayNonEmpty(changed) ||
      (yield* branchCarries(root, base.value, TRAILER))
    ) {
      return [];
    }
    return pipe(
      changed,
      Arr.map((name): Problem => problemInFile(RULE)(files.join(root, name), MESSAGE)),
    );
  },
);
