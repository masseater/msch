import { Array as Arr, Effect, pipe } from "effect";

import type { Package } from "#/publish-workspace/release-package.ts";

import type { BundledPackages } from "./bundled-packages.ts";
import { dependencyChanges } from "./dependency-changes.ts";
import { ownRaise } from "./own-raise.ts";
import { isWaiting } from "./release-start.ts";
import { releasedPackages } from "./released-packages.ts";
import { repositoryPackages } from "./repository-packages.ts";

/** @hime5 msch.release-changes.lookup-concurrency */
const LOOKUP_CONCURRENCY = 8;

const ownRaises = Effect.fn(function* ownRaises(
  head: string,
  bundled: BundledPackages,
  packages: readonly Package[],
) {
  const { released, unshown } = yield* releasedPackages(head, packages);
  const changesOf = yield* dependencyChanges(bundled);
  const scope = { bundled, changesOf };
  const found = yield* Effect.forEach(released, (entry) => ownRaise(scope, head, entry), {
    concurrency: LOOKUP_CONCURRENCY,
  });
  return {
    released: pipe(
      released,
      Arr.map(({ pack }) => pack),
    ),
    raises: Arr.getSomes(found),
    unshown,
  };
});

/** @internal */
export const ownRaisesAt = Effect.fn(function* ownRaisesAt(head: string) {
  const { bundled, packages } = yield* repositoryPackages(() => true);
  const { released, raises } = yield* ownRaises(head, bundled, packages);
  const onNpm = pipe(
    released,
    Arr.filter((pack) => !isWaiting(pack)),
  );
  return { packages, released: onNpm, raises };
});

/** @internal */
export const changedSinceRelease = Effect.fn(function* changedSinceRelease(
  head: string,
  names: readonly string[],
) {
  const { bundled, packages } = yield* repositoryPackages(({ name }) => Arr.contains(names, name));
  const { raises, unshown } = yield* ownRaises(head, bundled, packages);
  return [
    ...pipe(
      raises,
      Arr.map(({ name }) => name),
    ),
    ...unshown,
  ];
});
