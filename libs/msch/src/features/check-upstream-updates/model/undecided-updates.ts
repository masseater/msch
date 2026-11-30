import { Array as Arr, Effect, Option, pipe } from "effect";
import type { HttpClient } from "effect/http";

import { PackageRoutesOf, packageRoutes } from "#/shared/lib/package-routes.ts";

import { newerVersions } from "./newer-versions.ts";
import { releasedVersions } from "./released-versions.ts";
import { upstreamRecords } from "./upstream-record.ts";
import type { UpstreamRecord } from "./upstream-record.ts";

const LOOKUP_CONCURRENCY = 4;

/** @internal */
export interface UndecidedUpdate {
  readonly file: string;
  readonly line: number;
  readonly upstream: string;
  readonly reviewed: string;
  readonly outcome: "undecided" | "unchecked";
  readonly detail: string;
}

const releasesText = (count: number, latest: string): string =>
  `${String(count)} newer, the latest is ${latest}`;

const updateOf = (
  record: UpstreamRecord,
): Effect.Effect<Option.Option<UndecidedUpdate>, never, HttpClient.HttpClient> => {
  const base = {
    file: record.file,
    line: record.line,
    upstream: record.key,
    reviewed: record.reviewed,
  };
  return releasedVersions(record.source).pipe(
    Effect.match({
      onSuccess: (versions) => {
        const newer = newerVersions(record.reviewed)(versions);
        return pipe(
          Arr.last(newer),
          Option.map((latest): UndecidedUpdate => ({
            ...base,
            outcome: "undecided",
            detail: releasesText(newer.length, latest),
          })),
        );
      },
      onFailure: (error) =>
        Option.some<UndecidedUpdate>({ ...base, outcome: "unchecked", detail: String(error) }),
    }),
  );
};

/** @internal */
export const undecidedUpdates = Effect.fn("undecidedUpdates")(function* undecidedUpdates(
  root: string,
) {
  const { records } = yield* upstreamRecords(root);
  const routes = yield* packageRoutes(root);
  const found = yield* Effect.forEach(records, updateOf, { concurrency: LOOKUP_CONCURRENCY }).pipe(
    Effect.provideService(PackageRoutesOf, routes),
  );
  return Arr.getSomes(found);
});
