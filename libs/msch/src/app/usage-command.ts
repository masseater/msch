import {
  CALLS_METRIC,
  mergeTallies,
  talliesIn,
  usageMetricsOf,
} from "@r_masseater/node-repo/usage-meter/report";
import type { Tally } from "@r_masseater/node-repo/usage-meter/report";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Clock, Console, Effect, FileSystem, Option, Path, pipe } from "effect";
import { Command, Flag } from "effect/cli";
import { HttpClient, HttpClientRequest } from "effect/http";

import { USAGE_SPOOL } from "#/shared/config/index.ts";

import { ownRepository } from "./callers-command.ts";

/** @hime5 msch.usage-command.metrics-path OTLP/HTTP route appended to the endpoint base URL where the usage counters are posted. */
const METRICS_PATH = "/v1/metrics";

/** @hime5 msch.usage-command.unauthorized-status HTTP status meaning the endpoint rejected the request for lacking credentials, after which the counters are dropped. */
const UNAUTHORIZED = 401;

/** @hime5 msch.usage-command.forbidden-status HTTP status meaning the endpoint refused the credentials it got, after which the counters are dropped. */
const FORBIDDEN = 403;

/** @hime5 msch.usage-command.success-status-from Lowest HTTP status counted as success, after which the spool files are removed. */
const OK_FROM = 200;

/** @hime5 msch.usage-command.success-status-below First HTTP status past the success range, bounding which answers empty the spool. */
const OK_BELOW = 300;

/** @hime5 msch.usage-command.service-name OpenTelemetry service name the usage metrics are reported under. */
const SERVICE_NAME = "msch";

/** @hime5 msch.usage-command.nanos-per-milli Factor converting the clock's milliseconds into the nanosecond timestamps OTLP expects. */
const NANOS_PER_MILLI = 1_000_000n;

const spoolFiles = Effect.fn("spoolFiles")(function* spoolFiles(spool: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const names = yield* fs
    .readDirectory(spool)
    .pipe(Effect.orElseSucceed((): readonly string[] => []));
  return pipe(
    names,
    Arr.map((name) => path.join(spool, name)),
  );
});

const removed = (files: readonly string[]): Effect.Effect<void, never, FileSystem.FileSystem> =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) =>
      Effect.forEach(files, (file) => fs.remove(file).pipe(Effect.ignore), {
        concurrency: "unbounded",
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

/** @internal */
export interface Target {
  readonly endpoint: string;
}

const spooledTallies = Effect.fn("spooledTallies")(function* spooledTallies(
  files: readonly string[],
) {
  const fs = yield* FileSystem.FileSystem;
  const texts = yield* Effect.forEach(
    files,
    (file) => fs.readFileString(file).pipe(Effect.orElseSucceed(() => "")),
    { concurrency: "unbounded" },
  );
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
): Effect.Effect<void, never, FileSystem.FileSystem> => {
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

/** @internal */
export const sendUsage = Effect.fn("sendUsage")(function* sendUsage(root: string, target: Target) {
  const path = yield* Path.Path;
  const files = yield* spoolFiles(path.join(root, USAGE_SPOOL));
  const tallies = yield* spooledTallies(files);
  if (Arr.isReadonlyArrayEmpty(tallies)) {
    return yield* removed(files);
  }
  return yield* sentOrKept(target, files, tallies);
});

const usage = Effect.fn("usage")(function* usage(target: Target) {
  const repository = yield* RepositoryFiles;
  return yield* sendUsage(repository.resolve("."), target);
});

/** @hime5 msch.usage-command.command CLI command that sends the calls metered libraries counted during the checks and then empties the spool. @internal */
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
