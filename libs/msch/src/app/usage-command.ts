import {
  CALLS_METRIC,
  mergeTallies,
  talliesIn,
  usageMetricsOf,
} from "@r_masseater/masseater-utils/usage-meter/report";
import type { Tally } from "@r_masseater/masseater-utils/usage-meter/report";
import {
  Array as Arr,
  Clock,
  Config,
  Console,
  Effect,
  FileSystem,
  Option,
  Path,
  Redacted,
  pipe,
} from "effect";
import { Command, Flag } from "effect/cli";
import { HttpClient, HttpClientRequest } from "effect/http";

import { USAGE_SPOOL } from "#/shared/config/index.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";

import { ownRepository } from "./callers-command.ts";

const METRICS_PATH = "/v1/metrics";

const UNAUTHORIZED = 401;

const FORBIDDEN = 403;

const OK_FROM = 200;

const OK_BELOW = 300;

const SERVICE_NAME = "msch";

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

const withKey = (
  key: Option.Option<Redacted.Redacted>,
): ((request: HttpClientRequest.HttpClientRequest) => HttpClientRequest.HttpClientRequest) =>
  Option.match(key, {
    onNone: () => (request: HttpClientRequest.HttpClientRequest) => request,
    onSome: (value) => HttpClientRequest.bearerToken(Redacted.value(value)),
  });

const posted = Effect.fn("posted")(function* posted(input: {
  readonly endpoint: string;
  readonly key: Option.Option<Redacted.Redacted>;
  readonly body: unknown;
}) {
  const client = yield* HttpClient.HttpClient;
  const request = yield* HttpClientRequest.post(`${input.endpoint}${METRICS_PATH}`).pipe(
    withKey(input.key),
    HttpClientRequest.bodyJson(input.body),
  );
  return yield* client.execute(request);
});

/** @internal */
export interface Target {
  readonly endpoint: string;
  readonly apiKeyEnv: Option.Option<string>;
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

const refusalHint = (apiKeyEnv: Option.Option<string>): string =>
  Option.match(apiKeyEnv, {
    onNone: () => "Pass --api-key-env or let the proxy add the key.",
    onSome: (name) => `Set ${name} or let the proxy add the key.`,
  });

const isRefused = (status: number): boolean => status === UNAUTHORIZED || status === FORBIDDEN;

const answered = (
  target: Target,
  files: readonly string[],
  status: number,
): Effect.Effect<void, never, FileSystem.FileSystem> => {
  if (status >= OK_FROM && status < OK_BELOW) {
    return removed(files);
  }
  if (isRefused(status)) {
    return Console.error(
      `msch usage: the endpoint refused the counters (${String(status)}), so the ${CALLS_METRIC} counters of this run were dropped. ${refusalHint(target.apiKeyEnv)}`,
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
  const key = yield* Option.match(target.apiKeyEnv, {
    onNone: () => Effect.succeed(Option.none<Redacted.Redacted>()),
    onSome: (name) =>
      Config.option(Config.Redacted(name)).pipe(
        Effect.orElseSucceed(() => Option.none<Redacted.Redacted>()),
      ),
  });
  const body = yield* bodyOf(tallies);
  const sent = yield* posted({ endpoint: target.endpoint, key, body }).pipe(Effect.option);
  if (Option.isNone(sent)) {
    return yield* Console.error(
      "msch usage: the endpoint could not be reached, so the counters stay in the spool for the next run.",
    );
  }
  return yield* answered(target, files, sent.value.status);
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

/** @internal */
export const usageCommand = Command.make(
  "usage",
  {
    endpoint: Flag.String("endpoint").pipe(
      Flag.withDescription("Sends the counters to this OTLP/HTTP base URL"),
    ),
    apiKeyEnv: Flag.String("api-key-env").pipe(
      Flag.withDescription("Reads the bearer token from this environment variable"),
      Flag.optional,
    ),
  },
  usage,
).pipe(
  Command.withDescription(
    "Sends the calls that metered libraries counted during the checks, then empties the spool",
  ),
);
