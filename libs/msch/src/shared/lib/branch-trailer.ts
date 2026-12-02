import { Array as Arr, Effect, pipe } from "effect";

import { RepositoryFiles } from "./repository-files.ts";

/** @internal */
export const branchCarries = Effect.fn("branchCarries")(function* branchCarries(
  root: string,
  base: string,
  trailer: RegExp,
) {
  const files = yield* RepositoryFiles;
  const messages = yield* files.commitMessages(root, base);
  return pipe(
    messages,
    Arr.some((commit) => trailer.test(commit)),
  );
});
