import { Array as Arr, Effect, Option, pipe } from "effect";

import type { Bump } from "#/publish-workspace/bump.ts";
import type { Package } from "#/publish-workspace/release-package.ts";
import { repositoryTags } from "#/publish-workspace/tags.ts";
import type { Tags } from "#/publish-workspace/tags.ts";

import { reachCommits, rootCommit } from "./history.ts";
import { startOf } from "./release-start.ts";

/** @hime5 msch.released-packages.lookup-concurrency */
const LOOKUP_CONCURRENCY = 8;

/**
 * @hime5 msch.released-packages.released
 * @internal
 */
export interface Released {
  readonly pack: Package;
  readonly from: string;
  readonly since: string;
  readonly least: Option.Option<Bump>;
}

/** @hime5 msch.released-packages.looked */
interface Looked {
  readonly pack: Package;
  readonly released: Option.Option<Released>;
  readonly shown: boolean;
}

type FirstCommit = ReturnType<typeof rootCommit>;

const releasedOf = Effect.fn(function* releasedOf(first: FirstCommit, tags: Tags, pack: Package) {
  const start = yield* startOf(tags, pack);
  if (Option.isNone(start)) {
    yield* Effect.logInfo(`${pack.name} ${pack.version} is not out yet, so it is released first`);
    return Option.none<Released>();
  }
  const { from, since, least } = start.value;
  if (Option.isSome(since)) {
    return Option.some<Released>({ pack, from, since: since.value, least });
  }
  yield* Effect.logInfo(
    `${pack.name} ${from} has no release commit in this repository, so every commit since the first counts`,
  );
  const root = yield* first;
  return Option.some<Released>({ pack, from, since: root, least });
});

const lookedAt = Effect.fn(function* lookedAt(first: FirstCommit, tags: Tags, pack: Package) {
  return yield* releasedOf(first, tags, pack).pipe(
    Effect.map((released): Looked => ({ pack, released, shown: true })),
    Effect.catchTag("ProvenanceNotShown", ({ message }) =>
      Effect.logInfo(message).pipe(
        Effect.as<Looked>({ pack, released: Option.none(), shown: false }),
      ),
    ),
  );
});

/** @internal */
export const releasedPackages = Effect.fn(function* releasedPackages(
  head: string,
  packages: readonly Package[],
) {
  const tags = yield* repositoryTags();
  const first = yield* Effect.cached(rootCommit(head));
  const looked = yield* Effect.forEach(packages, (pack) => lookedAt(first, tags, pack), {
    concurrency: LOOKUP_CONCURRENCY,
  });
  const released = pipe(
    looked,
    Arr.map((one) => one.released),
    Arr.getSomes,
  );
  yield* reachCommits(
    head,
    pipe(
      released,
      Arr.map(({ since }) => since),
    ),
  );
  const unshown = pipe(
    looked,
    Arr.filter(({ shown }) => !shown),
    Arr.map(({ pack }) => pack.name),
  );
  return { released, unshown };
});
