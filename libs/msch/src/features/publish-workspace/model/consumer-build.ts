import { finished, mustSucceed, outputOf } from "@r_masseater/node-repo/github-workflow";
import {
  Array as Arr,
  Console,
  Effect,
  FileSystem,
  Option,
  Path,
  Record as Rec,
  Result,
  Schema,
  String as Str,
  pipe,
} from "effect";
import { Base64 } from "effect/encoding";

import type { Tarballs } from "./compat-workspace.ts";
import type { Consumer } from "./consumer-repositories.ts";

const PNPMFILE = ".pnpmfile.cjs";
const TASK = "msch";
const SUCCESS = 0;
const OVERRIDES_ENV = "MSCH_CONSUMER_OVERRIDES";
const PUBLISHED = "latest";

const TaskGraph = Schema.Struct({ tasks: Schema.Record(Schema.String, Schema.Unknown) }).pipe(
  Schema.fromJsonString,
);

const Overridden = Schema.Struct({
  overrides: Schema.Record(Schema.String, Schema.String),
  natives: Schema.Record(Schema.String, Schema.Array(Schema.String)),
}).pipe(Schema.fromJsonString);

/** @internal */
export type Overrides = typeof Overridden.Type;

/** @internal */
export interface Build {
  readonly tarballs: Tarballs;
  readonly natives: Readonly<Record<string, readonly string[]>>;
}

/** @internal */
export const newBuildOverrides = ({ tarballs, natives }: Build): Overrides => ({
  overrides: pipe(
    tarballs,
    Rec.map((file) => `file:${file}`),
  ),
  natives,
});

/** @internal */
export const publishedOverrides = ({ natives }: Build): Overrides => ({
  overrides: pipe(
    natives,
    Rec.map(() => PUBLISHED),
  ),
  natives: {},
});

/** @internal */
export const PNPMFILE_SOURCE = Arr.join(
  [
    `const { overrides, natives } = JSON.parse(process.env.${OVERRIDES_ENV});`,
    "module.exports = {",
    "  hooks: {",
    "    updateConfig(config) {",
    "      return { ...config, overrides: { ...config.overrides, ...overrides } };",
    "    },",
    "    readPackage(manifest) {",
    "      for (const name of natives[manifest.name] || []) {",
    "        manifest.optionalDependencies = { ...manifest.optionalDependencies, [name]: overrides[name] };",
    "      }",
    "      return manifest;",
    "    },",
    "  },",
    "};",
    "",
  ],
  "\n",
);

/** @internal */
export interface Clone {
  readonly fullName: string;
  readonly directory: string;
  readonly token: Option.Option<string>;
}

const WITHOUT_LFS_OBJECTS: readonly string[] = [
  "-c",
  "filter.lfs.smudge=git-lfs smudge --skip -- %f",
  "-c",
  "filter.lfs.process=git-lfs filter-process --skip",
];

const headerOf = (token: string): string =>
  `http.https://github.com/.extraheader=Authorization: basic ${Base64.encode(`x-access-token:${token}`)}`;

/** @internal */
export const cloneArguments = ({ fullName, directory, token }: Clone): readonly string[] => [
  ...Option.match(token, {
    onNone: (): readonly string[] => [],
    onSome: (value): readonly string[] => ["-c", headerOf(value)],
  }),
  "clone",
  ...WITHOUT_LFS_OBJECTS,
  "--depth",
  "1",
  "--quiet",
  `https://github.com/${fullName}.git`,
  directory,
];

const stateOf = Effect.fn("consumers.state")(function* stateOf(directory: string) {
  const status = yield* outputOf({
    command: "git",
    args: ["status", "--porcelain=v1", "--untracked-files=all"],
    cwd: directory,
  });
  const diff = yield* outputOf({ command: "git", args: ["diff"], cwd: directory });
  return `${status}\n${diff}`;
});

const REPORTED_LINES = 40;

const tailOf = (output: string): string =>
  pipe(Str.split("\n")(output), Arr.takeRight(REPORTED_LINES), Arr.join("\n"));

const listingOf = Effect.fn("consumers.listing")(function* listingOf(directory: string) {
  const { code, output } = yield* finished({
    command: "vp",
    args: ["run", "--json"],
    cwd: directory,
  });
  if (code !== SUCCESS) {
    return Result.fail(`vp run --json exited with ${String(code)}:\n${tailOf(output)}`);
  }
  const { tasks } = yield* Schema.decodeEffect(TaskGraph)(output);
  return Result.succeed(Rec.has(tasks, TASK));
});

const taskReason = Effect.fn("consumers.task")(function* taskReason(directory: string) {
  const before = yield* stateOf(directory);
  const { code, output } = yield* finished({
    command: "vp",
    args: ["run", "--no-cache", TASK],
    cwd: directory,
  });
  const after = yield* stateOf(directory);
  if (code !== SUCCESS) {
    return Option.some(`vp run ${TASK} exited with ${String(code)}:\n${tailOf(output)}`);
  }
  return Option.liftPredicate(after, (state) => state !== before).pipe(
    Option.map((state) => `vp run ${TASK} rewrote files:\n${state}`),
  );
});

const brokenReason = Effect.fn("consumers.reason")(function* brokenReason(directory: string) {
  const listing = yield* listingOf(directory);
  if (Result.isFailure(listing)) {
    return Option.some(listing.failure);
  }
  if (!listing.success) {
    return Option.none<string>();
  }
  return yield* taskReason(directory);
});

const installFailure = Effect.fn("consumers.install")(function* installFailure(
  directory: string,
  options: Readonly<{ flag: string; env: Readonly<Record<string, string>> }>,
) {
  const { code, output } = yield* finished({
    command: "vp",
    args: ["install", options.flag],
    cwd: directory,
    env: options.env,
  });
  return Option.liftPredicate(code, (exit) => exit !== SUCCESS).pipe(
    Option.map(
      (exit) => `vp install ${options.flag} exited with ${String(exit)}:\n${tailOf(output)}`,
    ),
  );
});

const thenTask = Effect.fn("consumers.thenTask")(function* thenTask(
  directory: string,
  failed: Option.Option<string>,
) {
  if (Option.isSome(failed)) {
    return failed;
  }
  return yield* brokenReason(directory);
});

const installWith = Effect.fn("consumers.installWith")(function* installWith(
  directory: string,
  overrides: Overrides,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const pnpmfile = path.join(directory, PNPMFILE);
  const encoded = yield* Schema.encodeEffect(Overridden)(overrides);
  yield* fileSystem.writeFileString(pnpmfile, PNPMFILE_SOURCE);
  const failed = yield* installFailure(directory, {
    flag: "--no-frozen-lockfile",
    env: { [OVERRIDES_ENV]: encoded },
  });
  yield* fileSystem.remove(pnpmfile);
  yield* mustSucceed({ command: "git", args: ["checkout", "--", "."], cwd: directory });
  return failed;
});

const withOverrides = Effect.fn("consumers.withOverrides")(function* withOverrides(
  directory: string,
  overrides: Overrides,
) {
  yield* mustSucceed({ command: "git", args: ["clean", "-fdq"], cwd: directory });
  const failed = yield* installWith(directory, overrides);
  return yield* thenTask(directory, failed);
});

/** @internal */
export interface Checked {
  readonly consumer: Consumer;
  readonly build: Build;
  readonly token: Option.Option<string>;
}

const cloned = Effect.fn("consumers.clone")(function* cloned({ consumer, token }: Checked) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fileSystem.makeTempDirectoryScoped();
  const directory = path.join(root, "consumer");
  yield* mustSucceed({
    command: "git",
    args: cloneArguments({ fullName: consumer.fullName, directory, token }),
  });
  return directory;
});

const verdict = Effect.fn("consumers.verdict")(function* verdict(
  { consumer, build }: Checked,
  directory: string,
) {
  const reason = yield* withOverrides(directory, newBuildOverrides(build));
  if (Option.isNone(reason)) {
    yield* Console.log(`${consumer.fullName}: installs and passes ${TASK} with the new build`);
    return reason;
  }
  const baseline = yield* withOverrides(directory, publishedOverrides(build));
  if (Option.isSome(baseline)) {
    yield* Console.log(
      `${consumer.fullName}: already fails with the versions on npm, skipped:\n${baseline.value}`,
    );
    return Option.none<string>();
  }
  return Option.some(`${consumer.fullName}: ${reason.value}`);
});

/** @internal */
export const checkConsumer = Effect.fn("consumers.check")(function* checkConsumer(
  checked: Checked,
) {
  const directory = yield* cloned(checked);
  return yield* verdict(checked, directory);
}, Effect.scoped);
