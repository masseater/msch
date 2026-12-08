import { Array as Arr, Effect, Option, pipe } from "effect";
import type { HttpClient } from "effect/http";

import { newerVersions } from "./newer-versions.ts";
import { releasedVersions } from "./released-versions.ts";
import { upstreamRecords } from "./upstream-record.ts";
import type { UpstreamRecord } from "./upstream-record.ts";

/**
 * How many upstreams are looked up at once, to stay gentle on registries and the GitHub API.
 * @hime5 msch.undecided-updates.lookup-concurrency
 */
const LOOKUP_CONCURRENCY = 4;

/**
 * Upstream record that has newer releases than the one last reviewed, or that could not be checked.
 * @internal
 */
export interface UndecidedUpdate {
  readonly file: string;
  readonly line: number;
  readonly upstream: string;
  readonly reviewed: string;
  readonly outcome: "undecided" | "unchecked";
  readonly detail: string;
}

/** Summarizes how many releases are newer and which is the latest. */
const releasesText = (count: number, latest: string): string =>
  `${String(count)} newer, the latest is ${latest}`;

/**
 * Checks one upstream record for releases newer than the reviewed one, reporting a failed lookup as
 * unchecked.
 */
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

/**
 * Lists every upstream record in a repository whose newer releases still await a decision.
 * @internal
 */
export const undecidedUpdates = Effect.fn("undecidedUpdates")(function* undecidedUpdates(
  root: string,
) {
  const { records } = yield* upstreamRecords(root);
  const found = yield* Effect.forEach(records, updateOf, { concurrency: LOOKUP_CONCURRENCY });
  return Arr.getSomes(found);
});
