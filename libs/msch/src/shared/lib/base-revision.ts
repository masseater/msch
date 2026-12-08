import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Config, Effect, Option } from "effect";

/** @hime5 msch.base-revision.default-base Branch that changes are compared against when no other base is set. */
const DEFAULT_BASE = "origin/main";

/** @hime5 msch.base-revision.base-name Branch that changes are compared against, taken from VPA_BASE when set. @internal */
export const baseName = Config.option(Config.String("VPA_BASE")).pipe(
  Effect.orDie,
  Effect.map(Option.getOrElse(() => DEFAULT_BASE)),
);

/** @internal */
export const baseRevision = Effect.fn("baseRevision")(function* baseRevision(root: string) {
  const files = yield* RepositoryFiles;
  const base = yield* baseName;
  return yield* files.mergeBase(root, base);
});
