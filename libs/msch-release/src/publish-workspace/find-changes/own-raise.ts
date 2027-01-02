import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import semver from "semver";

import { bumpOf, nextVersion, strongestOf } from "#/publish-workspace/bump.ts";
import { raiseFor } from "#/publish-workspace/raise.ts";

import { bundledPaths } from "./bundled-packages.ts";
import type { BundledPackages } from "./bundled-packages.ts";
import { pathEntries } from "./change-log.ts";
import type { dependencyChanges } from "./dependency-changes.ts";
import type { Released } from "./released-packages.ts";
import { shippedMessages } from "./shipped-files.ts";
import { withoutUnshippedEdits } from "./unshipped-edits.ts";

const subjectsOf = (messages: readonly string[]): readonly string[] =>
  pipe(
    messages,
    Arr.map((message) => Arr.headNonEmpty(Str.split(message, "\n"))),
    Arr.filter(Str.isNonEmpty),
    Arr.dedupe,
  );

/**
 * @hime5 msch.own-raise.scope
 * @internal
 */
export interface Scope {
  readonly bundled: BundledPackages;
  readonly changesOf: Effect.Success<ReturnType<typeof dependencyChanges>>;
}

/** @internal */
export const ownRaise = Effect.fn(function* ownRaise(
  { bundled, changesOf }: Scope,
  head: string,
  { pack, from, since, least }: Released,
) {
  const changes = yield* changesOf(pack, since, head);
  const paths = [pack.directory, ...bundledPaths(bundled, pack), ...changes.paths];
  const logged = yield* pathEntries(paths, since, head);
  const entries = yield* withoutUnshippedEdits(logged, { since, head });
  const messages = [...shippedMessages(entries, paths), ...changes.messages];
  const raised = raiseFor(pack, subjectsOf(messages));
  return pipe(
    messages,
    Arr.map(bumpOf),
    strongestOf,
    Option.orElse(() => least),
    Option.flatMap((bump) => nextVersion(from, bump)),
    Option.filter((to) => semver.gt(to, pack.version)),
    Option.map(raised),
  );
});
