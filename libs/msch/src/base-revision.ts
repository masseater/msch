import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Config, Effect, Option, Result, Schema, String as Str, pipe } from "effect";

const taggedError = Schema.TaggedError;

/** @hime5 msch.base-revision.variable */
const VARIABLE = "VPA_BASE";

/** @hime5 msch.base-revision.default-branches */
const DEFAULT_BRANCHES: readonly string[] = ["origin/main", "origin/HEAD"];

/** @hime5 msch.base-revision.pushed-branch */
const PUSHED_BRANCH = ["for-each-ref", "--count=1", "--format=%(refname)", "refs/remotes/origin"];

/** @hime5 msch.base-revision.default-branch-not-found */
const DEFAULT_BRANCH_NOT_FOUND =
  "neither origin/main nor the default branch of origin shares a commit with HEAD in this checkout, so nothing tells what the change started from. In a shallow clone run git fetch --unshallow origin, and in a clone of one branch run git fetch origin main:refs/remotes/origin/main.";

const givenBaseNotFound = (name: string): string =>
  `${VARIABLE} is ${name}, which shares no commit with HEAD in this checkout, so nothing tells what the change started from. Fetch the history of both, or unset ${VARIABLE}.`;

/** @internal */
export class BaseNotFound extends taggedError<BaseNotFound, { readonly brand: unique symbol }>()(
  "BaseNotFound",
  { message: Schema.String },
) {}

/** @hime5 msch.base-revision.base */
interface Base {
  readonly name: string;
  readonly revision: string;
}

/** @hime5 msch.base-revision.given-base */
const givenBase = Config.option(Config.String(VARIABLE)).pipe(Effect.orDie);

const sharedWith = Effect.fn(function* sharedWith(root: string, names: readonly string[]) {
  const files = yield* RepositoryFiles;
  return yield* Effect.findFirstFilter(names, (name) =>
    files
      .mergeBase(root, name)
      .pipe(
        Effect.map(Option.map((revision): Base => ({ name, revision }))),
        Effect.map(Result.fromOption(() => name)),
      ),
  );
});

const notFound = (given: Option.Option<string>): BaseNotFound =>
  BaseNotFound.make({
    message: Option.match(given, {
      onNone: () => DEFAULT_BRANCH_NOT_FOUND,
      onSome: givenBaseNotFound,
    }),
  });

const hasPushedBranch = Effect.fn(function* hasPushedBranch(root: string) {
  const files = yield* RepositoryFiles;
  const branch = yield* files.gitOutput(root, PUSHED_BRANCH);
  return Option.exists(branch, Str.isNonEmpty);
});

/** @internal */
export const comparedBase = Effect.fn(function* comparedBase(root: string) {
  const given = yield* givenBase;
  const names = Option.match(given, { onNone: () => DEFAULT_BRANCHES, onSome: Arr.of });
  const base = yield* sharedWith(root, names);
  if (Option.isSome(base)) {
    return base;
  }
  const pushed = yield* hasPushedBranch(root);
  if (Option.isSome(given) || pushed) {
    return yield* notFound(given);
  }
  return base;
});

/** @internal */
export const baseRevision = Effect.fn(function* baseRevision(root: string) {
  const base = yield* comparedBase(root);
  return pipe(
    base,
    Option.map(({ revision }) => revision),
  );
});
