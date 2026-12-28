import { sentPatiently } from "@r_masseater/msch-workspace/lookup";
import { abbreviatedLookup } from "@r_masseater/msch-workspace/package-routes";
import type { npmPublishTimes } from "@r_masseater/msch-workspace/registry-releases";
import { Array as Arr, Effect, HashMap, Record as Rec, Schema } from "effect";
import type { Result } from "effect";
import type { HttpClient } from "effect/http";
import { HttpClientResponse } from "effect/http";

type LookupError = Effect.Error<ReturnType<typeof npmPublishTimes>>;

/** @hime5 msch.npm-versions.not-found */
const NOT_FOUND = 404;

/** @hime5 msch.npm-versions.lookup-concurrency */
const LOOKUP_CONCURRENCY = 4;

/** @hime5 msch.npm-versions.packument */
const Packument = Schema.Struct({ versions: Schema.Record(Schema.String, Schema.Unknown) });

/**
 * @hime5 msch.npm-versions.looked-up
 * @internal
 */
export type LookedUp = Result.Result<readonly string[], LookupError>;

const publishedVersions = Effect.fn(function* publishedVersions(name: string) {
  const response = yield* sentPatiently(abbreviatedLookup(name));
  if (response.status === NOT_FOUND) {
    return [];
  }
  const { versions } = yield* HttpClientResponse.filterStatusOk(response).pipe(
    Effect.flatMap(HttpClientResponse.schemaBodyJson(Packument)),
  );
  return Rec.keys(versions);
});

const lookedUp = (
  name: string,
): Effect.Effect<readonly [string, LookedUp], never, HttpClient.HttpClient> =>
  publishedVersions(name).pipe(
    Effect.result,
    Effect.map((found) => [name, found] as const),
  );

/** @internal */
export const versionsOnNpm = Effect.fn(function* versionsOnNpm(names: readonly string[]) {
  const found = yield* Effect.forEach(Arr.dedupe(names), lookedUp, {
    concurrency: LOOKUP_CONCURRENCY,
  });
  return HashMap.fromIterable(found);
});
