import { USAGE_SPOOL } from "@r_masseater/msch-vocabulary";
import { repositoryOrigin, slugOf } from "@r_masseater/msch-workspace/repository-origin";
import { drainUsage } from "@r_masseater/node-repo/usage";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Config, Console, Effect, Option, Path, Result } from "effect";
import { HttpClient, HttpClientRequest } from "effect/http";

/** @hime5 msch.send-usage.metrics-path */
const METRICS_PATH = "/v1/metrics";

/** @hime5 msch.send-usage.unauthorized-status */
const UNAUTHORIZED = 401;

/** @hime5 msch.send-usage.forbidden-status */
const FORBIDDEN = 403;

/** @hime5 msch.send-usage.success-status-from */
const OK_FROM = 200;

/** @hime5 msch.send-usage.success-status-below */
const OK_BELOW = 300;

/** @hime5 msch.send-usage.service-name */
const SERVICE_NAME = "msch";

/**
 * @hime5 msch.send-usage.target
 * @internal
 */
export interface Target {
  readonly endpoint: string;
}

const isRefused = (status: number): boolean => status === UNAUTHORIZED || status === FORBIDDEN;

const isTaken = Effect.fn(function* isTaken(status: number) {
  if (status >= OK_FROM && status < OK_BELOW) {
    return true;
  }
  if (isRefused(status)) {
    yield* Console.error(
      `msch usage: the endpoint refused the counters (${String(status)}), so the counters of this run were dropped. Let the proxy add the key.`,
    );
    return true;
  }
  yield* Console.error(
    `msch usage: the endpoint answered ${String(status)}, so the counters stay in the spool for the next run.`,
  );
  return false;
});

const sentTo = ({
  endpoint,
}: Target): ((metrics: unknown) => Effect.Effect<boolean, never, HttpClient.HttpClient>) =>
  Effect.fnUntraced(function* send(metrics: unknown) {
    const client = yield* HttpClient.HttpClient;
    const sent = yield* HttpClientRequest.post(`${endpoint}${METRICS_PATH}`).pipe(
      HttpClientRequest.bodyJson(metrics),
      Effect.flatMap(client.execute),
      Effect.result,
    );
    if (Result.isSuccess(sent)) {
      return yield* isTaken(sent.success.status);
    }
    yield* Console.error(
      `msch usage: the endpoint could not be reached, so the counters stay in the spool for the next run: ${sent.failure.message}`,
    );
    return false;
  });

const repositoryName = Effect.fn(function* repositoryName(root: string) {
  const origin = yield* repositoryOrigin(root);
  const named = Option.match(origin, { onNone: () => "", onSome: slugOf });
  return yield* Config.String("GITHUB_REPOSITORY").pipe(Effect.orElseSucceed(() => named));
});

/** @internal */
export const sendUsage = Effect.fn(function* sendUsage(root: string, target: Target) {
  const path = yield* Path.Path;
  const name = yield* repositoryName(root);
  return yield* drainUsage({
    spool: path.join(root, USAGE_SPOOL),
    resource: {
      "service.name": SERVICE_NAME,
      "vcs.repository.name": name,
    },
    send: sentTo(target),
  }).pipe(Effect.orDie);
});

/** @internal */
export const usage = Effect.fn(function* usage(target: Target) {
  const repository = yield* RepositoryFiles;
  return yield* sendUsage(repository.resolve("."), target);
});
