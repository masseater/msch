import { withSqliteStore } from "@r_masseater/node-repo/sqlite-store";
import {
  CALLS_METRIC,
  mergeTallies,
  talliesIn,
  usageMetricsOf,
} from "@r_masseater/node-repo/usage-meter/report";
import type { Tally } from "@r_masseater/node-repo/usage-meter/report";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Clock, Console, Effect, Option, Path, pipe } from "effect";
import { Command, Flag } from "effect/cli";
import { HttpClient, HttpClientRequest } from "effect/http";
import { KeyValueStore } from "effect/persistence";

import { USAGE_SPOOL } from "#/config/index.ts";

import { ownRepository } from "./callers-command.ts";

/** @hime5 msch.usage-command.metrics-path */
const METRICS_PATH = "/v1/metrics";

/** @hime5 msch.usage-command.unauthorized-status */
const UNAUTHORIZED = 401;

/** @hime5 msch.usage-command.forbidden-status */
const FORBIDDEN = 403;

/** @hime5 msch.usage-command.success-status-from */
const OK_FROM = 200;

/** @hime5 msch.usage-command.success-status-below */
const OK_BELOW = 300;

/** @hime5 msch.usage-command.service-name */
const SERVICE_NAME = "msch";

/** @hime5 msch.usage-command.nanos-per-milli */
const NANOS_PER_MILLI = 1_000_000n;

const spoolKeys: Effect.Effect<readonly string[], never, KeyValueStore.KeyValueStore> =
  KeyValueStore.KeyValueStore.pipe(
    Effect.flatMap((store) => store.keys),
    Effect.orElseSucceed((): readonly string[] => []),
  );

const removed = (
  keys: readonly string[],
): Effect.Effect<void, never, KeyValueStore.KeyValueStore> =>
  KeyValueStore.KeyValueStore.pipe(
    Effect.flatMap((store) =>
      Effect.forEach(keys, (key) => store.remove(key).pipe(Effect.ignore), {
        concurrency: 1,
        discard: true,
      }),
    ),
  );

const posted = Effect.fn("posted")(function* posted(input: {
  readonly endpoint: string;
  readonly body: unknown;
}) {
  const client = yield* HttpClient.HttpClient;
  const request = yield* HttpClientRequest.post(`${input.endpoint}${METRICS_PATH}`).pipe(
    HttpClientRequest.bodyJson(input.body),
  );
  return yield* client.execute(request);
});

/**
 * @hime5 msch.usage-command.target
 * @internal
 */
export interface Target {
  readonly endpoint: string;
}

const spooledTallies = Effect.fn("spooledTallies")(function* spooledTallies(
  keys: readonly string[],
) {
  const store = yield* KeyValueStore.KeyValueStore;
  const textOf = (key: string): Effect.Effect<string> =>
    store.get(key).pipe(
      Effect.map((text) => text ?? ""),
      Effect.orElseSucceed(() => ""),
    );
  const texts = yield* Effect.forEach(keys, textOf, { concurrency: 1 });
  return mergeTallies(pipe(texts, Arr.flatMap(talliesIn)));
});

const bodyOf = Effect.fn("bodyOf")(function* bodyOf(tallies: readonly Tally[]) {
  const millis = yield* Clock.currentTimeMillis;
  const now = BigInt(millis) * NANOS_PER_MILLI;
  const name = yield* ownRepository().pipe(Effect.orElseSucceed(() => Option.none<string>()));
  return usageMetricsOf({
    resource: {
      "service.name": SERVICE_NAME,
      "vcs.repository.name": Option.getOrElse(name, () => ""),
    },
    startNanos: now,
    endNanos: now,
  })(tallies);
});

const isRefused = (status: number): boolean => status === UNAUTHORIZED || status === FORBIDDEN;

const answered = (
  files: readonly string[],
  status: number,
): Effect.Effect<void, never, KeyValueStore.KeyValueStore> => {
  if (status >= OK_FROM && status < OK_BELOW) {
    return removed(files);
  }
  if (isRefused(status)) {
    return Console.error(
      `msch usage: the endpoint refused the counters (${String(status)}), so the ${CALLS_METRIC} counters of this run were dropped. Let the proxy add the key.`,
    ).pipe(Effect.andThen(removed(files)));
  }
  return Console.error(
    `msch usage: the endpoint answered ${String(status)}, so the counters stay in the spool for the next run.`,
  );
};

const sentOrKept = Effect.fn("sentOrKept")(function* sentOrKept(
  target: Target,
  files: readonly string[],
  tallies: readonly Tally[],
) {
  const body = yield* bodyOf(tallies);
  const sent = yield* posted({ endpoint: target.endpoint, body }).pipe(Effect.option);
  if (Option.isNone(sent)) {
    return yield* Console.error(
      "msch usage: the endpoint could not be reached, so the counters stay in the spool for the next run.",
    );
  }
  return yield* answered(files, sent.value.status);
});

const spoolSent = Effect.fn("spoolSent")(function* spoolSent(target: Target) {
  const keys = yield* spoolKeys;
  const tallies = yield* spooledTallies(keys);
  if (Arr.isReadonlyArrayEmpty(tallies)) {
    return yield* removed(keys);
  }
  return yield* sentOrKept(target, keys, tallies);
});

/** @internal */
export const sendUsage = Effect.fn("sendUsage")(function* sendUsage(root: string, target: Target) {
  const path = yield* Path.Path;
  const inSpool = withSqliteStore({ file: path.join(root, USAGE_SPOOL) });
  return yield* spoolSent(target).pipe(inSpool, Effect.orDie);
});

const usage = Effect.fn("usage")(function* usage(target: Target) {
  const repository = yield* RepositoryFiles;
  return yield* sendUsage(repository.resolve("."), target);
});

/**
 * @hime5 msch.usage-command.command
 * @internal
 */
export const usageCommand = Command.make(
  "usage",
  {
    endpoint: Flag.String("endpoint").pipe(
      Flag.withDescription("Sends the counters to this OTLP/HTTP base URL"),
    ),
  },
  usage,
).pipe(
  Command.withDescription(
    "Sends the calls that metered libraries counted during the checks, then empties the spool",
  ),
);
