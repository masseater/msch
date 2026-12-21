import type { Command } from "@r_masseater/node-repo/github-workflow";
import { outputOf } from "@r_masseater/node-repo/github-workflow";
import { plainText } from "@r_masseater/node-repo/process";
import { Config, Duration, Effect, Option, Predicate, Schema, String as Str, pipe } from "effect";
import { ChildProcess } from "effect/process";

import { PUBLIC_REGISTRY } from "#/registries.ts";

/**
 * @hime5 msch.existence.registry-flags
 * @internal
 */
export const REGISTRY_FLAGS = ["--registry", PUBLIC_REGISTRY] as const;

/** @hime5 msch.existence.success */
const SUCCESS = 0;

/** @hime5 msch.existence.force-kill-after-seconds */
const FORCE_KILL_AFTER_SECONDS = 10;

/** @hime5 msch.existence.force-kill-after */
const FORCE_KILL_AFTER = Duration.seconds(FORCE_KILL_AFTER_SECONDS);

/** @hime5 msch.existence.npm-not-found */
const NPM_NOT_FOUND = "E404";

/** @hime5 msch.existence.http-not-found-text */
const HTTP_NOT_FOUND_TEXT = "404";

/** @hime5 msch.existence.http-not-found-code */
const HTTP_NOT_FOUND_CODE = 404;

/** @hime5 msch.existence.npm-error */
const NpmError = Schema.fromJsonString(
  Schema.Struct({ error: Schema.Struct({ code: Schema.String }) }),
);

/** @hime5 msch.existence.npm-version */
const NpmVersion = Schema.fromJsonString(Schema.String);

/** @hime5 msch.existence.npm-versions */
const NpmVersions = Schema.fromJsonString(
  Schema.Union([Schema.Array(Schema.String), Schema.String]),
);

/** @hime5 msch.existence.github-error */
const GitHubError = Schema.fromJsonString(
  Schema.Struct({ status: Schema.Union([Schema.String, Schema.Finite]) }),
);

const decodeNpmError = Schema.decodeOption(NpmError);

const decodeNpmVersion = Schema.decodeOption(NpmVersion);

const decodeNpmVersions = Schema.decodeOption(NpmVersions);

const decodeGitHubError = Schema.decodeOption(GitHubError);

const taggedError = Schema.TaggedError;

/** @internal */
export class ExistenceCheckFailed extends taggedError<
  ExistenceCheckFailed,
  { readonly brand: unique symbol }
>()("ExistenceCheckFailed", { message: Schema.String }) {}

/**
 * @hime5 msch.existence.process-output
 * @internal
 */
export interface ProcessOutput {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

/**
 * @hime5 msch.existence.npm-target
 * @internal
 */
export interface NpmTarget {
  readonly spec: string;
  readonly version: string;
}

const detailOf = ({ code, stdout, stderr }: ProcessOutput): string => {
  const err = Str.trim(stderr);
  if (Str.isNonEmpty(err)) {
    return err;
  }
  const out = Str.trim(stdout);
  if (Str.isNonEmpty(out)) {
    return out;
  }
  return `exit code ${String(code)}`;
};

const isNpmNotFound = (stdout: string): boolean =>
  Option.exists(decodeNpmError(Str.trim(stdout)), ({ error }) => error.code === NPM_NOT_FOUND);

const isGitHubNotFound = (stdout: string): boolean =>
  Option.exists(
    decodeGitHubError(Str.trim(stdout)),
    ({ status }) => status === HTTP_NOT_FOUND_TEXT || status === HTTP_NOT_FOUND_CODE,
  );

/** @internal */
export const captureCommand = Effect.fn(function* captureCommand({
  command,
  args,
  env,
  cwd,
  forceKillAfter = FORCE_KILL_AFTER,
}: Command) {
  const handle = yield* ChildProcess.make(command, args, {
    cwd,
    env,
    extendEnv: true,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    forceKillAfter,
  });
  const [stdout, stderr, code] = yield* Effect.all(
    [plainText(handle.stdout), plainText(handle.stderr), handle.exitCode],
    { concurrency: "unbounded" },
  );
  return { code, stdout, stderr } satisfies ProcessOutput;
}, Effect.scoped);

/** @internal */
export const classifyNpmView = (
  result: ProcessOutput,
  { spec, version }: NpmTarget,
): Effect.Effect<boolean, ExistenceCheckFailed> => {
  if (result.code === SUCCESS) {
    const trimmed = Str.trim(result.stdout);
    if (Str.isEmpty(trimmed)) {
      return Effect.succeed(false);
    }
    return Option.match(decodeNpmVersion(trimmed), {
      onNone: () =>
        Effect.fail(
          ExistenceCheckFailed.make({
            message: `npm view ${spec} returned unexpected output: ${detailOf(result)}`,
          }),
        ),
      onSome: (found) => Effect.succeed(found === version),
    });
  }
  if (isNpmNotFound(result.stdout)) {
    return Effect.succeed(false);
  }
  return Effect.fail(
    ExistenceCheckFailed.make({
      message: `npm view ${spec} failed (${String(result.code)}): ${detailOf(result)}`,
    }),
  );
};

/** @internal */
export const classifyNpmVersions = (
  result: ProcessOutput,
  name: string,
): Effect.Effect<readonly string[], ExistenceCheckFailed> => {
  if (result.code === SUCCESS) {
    const trimmed = Str.trim(result.stdout);
    if (Str.isEmpty(trimmed)) {
      return Effect.succeed([]);
    }
    return Option.match(decodeNpmVersions(trimmed), {
      onNone: () =>
        Effect.fail(
          ExistenceCheckFailed.make({
            message: `npm view ${name} versions returned unexpected output: ${detailOf(result)}`,
          }),
        ),
      onSome: (found) => {
        if (Predicate.isString(found)) {
          return Effect.succeed([found]);
        }
        return Effect.succeed(found);
      },
    });
  }
  if (isNpmNotFound(result.stdout)) {
    return Effect.succeed([]);
  }
  return Effect.fail(
    ExistenceCheckFailed.make({
      message: `npm view ${name} versions failed (${String(result.code)}): ${detailOf(result)}`,
    }),
  );
};

/** @internal */
export const npmVersions = Effect.fn(function* npmVersions(directory: string, name: string) {
  const result = yield* captureCommand({
    command: "npm",
    args: ["view", name, "versions", "--json", ...REGISTRY_FLAGS],
    cwd: directory,
  });
  return yield* classifyNpmVersions(result, name);
});

/** @internal */
export const classifyGitHubApi = (
  result: ProcessOutput,
  endpoint: string,
): Effect.Effect<Option.Option<string>, ExistenceCheckFailed> => {
  if (result.code === SUCCESS) {
    return Effect.succeedSome(result.stdout);
  }
  if (isGitHubNotFound(result.stdout)) {
    return Effect.succeedNone;
  }
  return Effect.fail(
    ExistenceCheckFailed.make({
      message: `gh api ${endpoint} failed (${String(result.code)}): ${detailOf(result)}`,
    }),
  );
};

/** @internal */
export const ghApiLookup = Effect.fn(function* ghApiLookup(endpoint: string) {
  const result = yield* captureCommand({ command: "gh", args: ["api", endpoint] });
  return yield* classifyGitHubApi(result, endpoint);
});

/** @internal */
export const ghApiExists = Effect.fn(function* ghApiExists(endpoint: string) {
  return yield* ghApiLookup(endpoint).pipe(Effect.map(Option.isSome));
});

/**
 * @hime5 msch.existence.repository-of
 * @internal
 */
export const repositoryOf = Effect.gen(function* resolveRepository() {
  const configured = yield* Config.option(Config.String("GITHUB_REPOSITORY"));
  const repository = pipe(configured, Option.filter(Str.isNonEmpty));
  if (Option.isSome(repository)) {
    return repository.value;
  }
  return yield* outputOf({
    command: "gh",
    args: ["repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"],
  });
});
