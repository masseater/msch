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

/**
 * OTLP/HTTP route appended to the endpoint base URL where the usage counters are posted.
 * @hime5 msch.usage-command.metrics-path
 */
const METRICS_PATH = "/v1/metrics";

/**
 * HTTP status meaning the endpoint rejected the request for lacking credentials, after which the
 * counters are dropped.
 * @hime5 msch.usage-command.unauthorized-status
 */
const UNAUTHORIZED = 401;

/**
 * HTTP status meaning the endpoint refused the credentials it got, after which the counters are
 * dropped.
 * @hime5 msch.usage-command.forbidden-status
 */
const FORBIDDEN = 403;

/**
 * Lowest HTTP status counted as success, after which the spool files are removed.
 * @hime5 msch.usage-command.success-status-from
 */
const OK_FROM = 200;

/**
 * First HTTP status past the success range, bounding which answers empty the spool.
 * @hime5 msch.usage-command.success-status-below
 */
const OK_BELOW = 300;

/**
 * OpenTelemetry service name the usage metrics are reported under.
 * @hime5 msch.usage-command.service-name
 */
const SERVICE_NAME = "msch";

/**
 * Factor converting the clock's milliseconds into the nanosecond timestamps OTLP expects.
 * @hime5 msch.usage-command.nanos-per-milli
 */
const NANOS_PER_MILLI = 1_000_000n;

/**
 * Lists the paths of the files in the usage spool directory, or nothing when the directory is
 * missing.
 */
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

/** Deletes the given spool files, ignoring any that cannot be removed. */
const removed = (files: readonly string[]): Effect.Effect<void, never, FileSystem.FileSystem> =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) =>
      Effect.forEach(files, (file) => fs.remove(file).pipe(Effect.ignore), {
        concurrency: "unbounded",
        discard: true,
      }),
    ),
  );

/** Sends a JSON metrics payload to the endpoint's OTLP metrics route and returns the response. */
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
 * Where the usage counters are sent: an OTLP/HTTP base URL.
 * @internal
 */
export interface Target {
  readonly endpoint: string;
}

/** Reads every spool file and merges the counters they hold, treating unreadable files as empty. */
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

/**
 * Builds the OTLP metrics payload for the counters, stamped with the current time and the
 * repository name.
 */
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

/** Tells whether an HTTP status means the endpoint rejected the credentials. */
const isRefused = (status: number): boolean => status === UNAUTHORIZED || status === FORBIDDEN;

/**
 * Acts on the endpoint's answer: removes the spool on success, drops it with a warning on refusal,
 * and keeps it otherwise.
 */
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

/**
 * Posts the counters and handles the answer, keeping the spool for the next run when the endpoint
 * cannot be reached.
 */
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

/**
 * Sends the counters spooled under a repository root to the endpoint, or just clears the spool when
 * it holds no counters.
 * @internal
 */
export const sendUsage = Effect.fn("sendUsage")(function* sendUsage(root: string, target: Target) {
  const path = yield* Path.Path;
  const files = yield* spoolFiles(path.join(root, USAGE_SPOOL));
  const tallies = yield* spooledTallies(files);
  if (Arr.isReadonlyArrayEmpty(tallies)) {
    return yield* removed(files);
  }
  return yield* sentOrKept(target, files, tallies);
});

/** Command handler that sends the spooled counters of the current repository. */
const usage = Effect.fn("usage")(function* usage(target: Target) {
  const repository = yield* RepositoryFiles;
  return yield* sendUsage(repository.resolve("."), target);
});

/**
 * CLI command that sends the calls metered libraries counted during the checks and then empties the
 * spool.
 * @internal
 * @hime5 msch.usage-command.command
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
