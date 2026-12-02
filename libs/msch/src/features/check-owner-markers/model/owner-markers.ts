import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { baseRevision } from "#/shared/lib/base-revision.ts";
import type { Problem, RuleName } from "#/shared/lib/problem.ts";
import { problemInFile } from "#/shared/lib/problem.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";

const RULE: RuleName = "owner-decision-removed";
const MARKER = /\(owner, \d{4}-\d{2}-\d{2}\)/gu;
const TRAILER = /^Owner-Decision-(?:Moved|Revoked):[ \t]*\S/mu;
const READ_CONCURRENCY = 16;
const HEAD = "HEAD";

interface Removal {
  readonly file: string;
  readonly markers: readonly string[];
}

const markersOf = (text: string): readonly string[] =>
  pipe(
    Str.matchAll(MARKER)(text),
    Arr.fromIterable,
    Arr.flatMap((hit) => Option.toArray(Arr.head(hit))),
  );

const countOf =
  (markers: readonly string[]) =>
  (marker: string): number =>
    pipe(
      markers,
      Arr.filter((candidate) => candidate === marker),
    ).length;

const lostMarkers = (before: readonly string[], after: readonly string[]): readonly string[] =>
  pipe(
    Arr.dedupe(before),
    Arr.flatMap((marker) =>
      pipe(
        before,
        Arr.filter((candidate) => candidate === marker),
        Arr.take(countOf(before)(marker) - countOf(after)(marker)),
      ),
    ),
  );

const removalOf = (file: string, lost: readonly string[]): readonly Removal[] =>
  pipe(
    Option.liftPredicate(lost, Arr.isReadonlyArrayNonEmpty),
    Option.map((markers): Removal => ({ file, markers })),
    Option.toArray,
  );

const messageOf = ({ markers }: Removal): string =>
  `removes ${Arr.join(markers, " ")}. Only the owner changes or removes an owner decision. When it moves to a stronger home, add the trailer "Owner-Decision-Moved: <new place>" to a commit of the branch. When the owner revoked it, add "Owner-Decision-Revoked: <the owner's words>".`;

const removalsSince = Effect.fn("removalsSince")(function* removalsSince(
  root: string,
  base: string,
) {
  const files = yield* RepositoryFiles;
  const changed = yield* files.changedFiles(root, base);
  const found = yield* Effect.forEach(
    changed,
    (name) =>
      Effect.gen(function* compare() {
        const before = yield* files.readAtRevision(root, base, name);
        const after = yield* files.readAtRevision(root, HEAD, name);
        const lost = lostMarkers(
          Option.match(before, { onNone: () => [], onSome: markersOf }),
          Option.match(after, { onNone: () => [], onSome: markersOf }),
        );
        return removalOf(files.join(root, name), lost);
      }),
    { concurrency: READ_CONCURRENCY },
  );
  return Arr.flatten(found);
});

const hasTrailer = Effect.fn("hasTrailer")(function* hasTrailer(root: string, base: string) {
  const files = yield* RepositoryFiles;
  const messages = yield* files.commitMessages(root, base);
  return pipe(
    messages,
    Arr.some((commit) => TRAILER.test(commit)),
  );
});

/** @internal */
export const checkOwnerMarkers = Effect.fn("checkOwnerMarkers")(function* checkOwnerMarkers(
  root: string,
) {
  const base = yield* baseRevision(root);
  if (Option.isNone(base)) {
    return [];
  }
  const removals = yield* removalsSince(root, base.value);
  if (!Arr.isReadonlyArrayNonEmpty(removals) || (yield* hasTrailer(root, base.value))) {
    return [];
  }
  return pipe(
    removals,
    Arr.map((removal): Problem => problemInFile(RULE)(removal.file, messageOf(removal))),
  );
});
