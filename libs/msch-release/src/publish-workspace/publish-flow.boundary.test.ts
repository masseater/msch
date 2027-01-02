import { expect, layer } from "@effect/vitest";
import {
  nodeRepositoryFiles,
  nodeServicesLayer,
} from "@r_masseater/repo-kit/node-repository-files";
import {
  Array as Arr,
  Clock,
  ConfigProvider,
  Effect,
  Exit,
  FileSystem,
  Layer,
  Option,
  Path,
  Predicate,
  Record as Rec,
  Ref,
  Schema,
  Sink,
  Stream,
  String as Str,
  pipe,
} from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import type { HttpClientRequest } from "effect/http";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { dispatchPending, planOf } from "./dispatch-publish/index.ts";
import { raisesAt } from "./propose-release/index.ts";
import { publishToNpm } from "./publish-npm/index.ts";
import { publishRelease } from "./release.ts";

/** @hime5 msch.test.publish-flow.repository */
const REPOSITORY = "acme/tools";

/** @hime5 msch.test.publish-flow.elsewhere */
const ELSEWHERE = "acme/before-the-split";

/** @hime5 msch.test.publish-flow.kit */
const KIT = "libs/kit";

/** @hime5 msch.test.publish-flow.cli */
const CLI = "libs/cli";

/** @hime5 msch.test.publish-flow.app */
const APP = "libs/app";

/** @hime5 msch.test.publish-flow.kit-package */
const KIT_PACKAGE = "@acme/kit";

/** @hime5 msch.test.publish-flow.cli-package */
const CLI_PACKAGE = "@acme/cli";

/** @hime5 msch.test.publish-flow.native-package */
const NATIVE_PACKAGE = "@acme/kit-linux-x64-gnu";

/** @hime5 msch.test.publish-flow.registry */
const REGISTRY = "https://registry.npmjs.org/";

/** @hime5 msch.test.publish-flow.attestations */
const ATTESTATIONS = `${REGISTRY}-/npm/v1/attestations/`;

/** @hime5 msch.test.publish-flow.api-prefix */
const API = `repos/${REPOSITORY}/`;

/** @hime5 msch.test.publish-flow.tag-prefix */
const TAG_PREFIX = "refs/tags/";

/** @hime5 msch.test.publish-flow.slsa */
const SLSA = "https://slsa.dev/provenance/v1";

/** @hime5 msch.test.publish-flow.not-found */
const NOT_FOUND = 404;

/** @hime5 msch.test.publish-flow.fake-pid */
const FAKE_PID = 7;

/** @hime5 msch.test.publish-flow.success */
const SUCCESS = 0;

/** @hime5 msch.test.publish-flow.failure */
const FAILURE = 1;

/** @hime5 msch.test.publish-flow.head-index */
const HEAD_INDEX = 0;

/** @hime5 msch.test.publish-flow.last-attempt */
const LAST_ATTEMPT = 20;

/** @hime5 msch.test.publish-flow.source */
interface Source {
  readonly repository: string;
  readonly commit: string;
  readonly provenance: "shown" | "late" | "none";
}

/** @hime5 msch.test.publish-flow.publish-run */
interface PublishRun {
  readonly directory: string;
  readonly status: string;
  readonly conclusion: Option.Option<string>;
  readonly sha: string;
}

/** @hime5 msch.test.publish-flow.assets */
type Assets = Readonly<Record<string, "starter" | "uploaded">>;

/** @hime5 msch.test.publish-flow.world */
interface World {
  readonly head: string;
  readonly verify: Readonly<Record<string, readonly string[]>>;
  readonly runs: readonly PublishRun[];
  readonly tags: Readonly<Record<string, string>>;
  readonly npm: Readonly<Record<string, Readonly<Record<string, Source>>>>;
  readonly dispatched: readonly string[];
  readonly releases: Readonly<Record<string, Assets>>;
  readonly tasks: Readonly<Record<string, readonly string[]>>;
  readonly uploads: "all" | "one";
  readonly assetsCommit: string;
  readonly refused: readonly string[];
}

/** @hime5 msch.test.publish-flow.answer */
interface Answer {
  readonly code: number;
  readonly stdout: string;
}

/** @hime5 msch.test.publish-flow.files */
type Files = Readonly<Record<string, string>>;

/** @hime5 msch.test.publish-flow.encoder */
const ENCODER = new TextEncoder();

/** @hime5 msch.test.publish-flow.json */
const Json = Schema.fromJsonString(Schema.Unknown);

const jsonOf = (value: unknown): string =>
  Option.getOrElse(Schema.encodeOption(Json)(value), () => "");

const printed = (stdout: string): Answer => ({ code: SUCCESS, stdout });

const answered = (value: unknown): Answer => printed(jsonOf(value));

/** @hime5 msch.test.publish-flow.github-missing */
const GITHUB_MISSING: Answer = {
  code: FAILURE,
  stdout: '{"message":"Not Found","status":"404"}',
};

const handleOf = ({ code, stdout }: Answer): ChildProcessSpawner.ChildProcessHandle => {
  const exitCode = ChildProcessSpawner.ExitCode(code);
  const reref: ChildProcessSpawner.Reref = Effect.void;
  const output = Stream.make(ENCODER.encode(stdout));
  return ChildProcessSpawner.makeHandle({
    pid: ChildProcessSpawner.ProcessId(FAKE_PID),
    exitCode: Effect.succeed(exitCode),
    exitStatus: Effect.succeed({ _tag: "Exited", code: exitCode }),
    isRunning: Effect.succeed(false),
    kill: () => Effect.void,
    stdin: Sink.drain,
    stdout: output,
    stderr: Stream.empty,
    all: output,
    getInputFd: () => Sink.drain,
    getOutputFd: () => Stream.empty,
    unref: Effect.succeed(reref),
  });
};

const after = (prefix: string, text: string): Option.Option<string> =>
  pipe(Option.liftPredicate(text, Str.startsWith(prefix)), Option.map(Str.slice(prefix.length)));

const firstAfter = (prefix: string, texts: readonly string[]): string =>
  pipe(
    texts,
    Arr.map((text) => after(prefix, text)),
    Arr.getSomes,
    Arr.head,
    Option.getOrElse(() => ""),
  );

const verifyRuns = ({ verify }: World): readonly (readonly [string, string])[] =>
  pipe(
    Rec.toEntries(verify),
    Arr.flatMap(([sha, conclusions]) =>
      pipe(
        conclusions,
        Arr.map((conclusion): readonly [string, string] => [sha, conclusion]),
      ),
    ),
  );

const verifyRunsOf = (world: World, query: string): Answer =>
  answered({
    workflow_runs: pipe(
      verifyRuns(world),
      Arr.map(([sha], id) => ({ sha, id })),
      Arr.filter(({ sha }) => Str.startsWith(`${sha}&`)(query)),
    ),
  });

const verdictOf = (world: World, path: string): Answer => {
  const id = Number(Arr.headNonEmpty(Str.split(path, "/")));
  return Option.match(Arr.get(verifyRuns(world), id), {
    onNone: () => GITHUB_MISSING,
    onSome: ([, conclusion]) => printed(conclusion),
  });
};

const publishRunsOf = ({ runs }: World): Answer =>
  answered({
    workflow_runs: pipe(
      runs,
      Arr.map(({ directory, status, conclusion, sha }, id) => ({
        id,
        run_attempt: LAST_ATTEMPT,
        display_title: `publish ${directory}`,
        status,
        conclusion: Option.getOrNull(conclusion),
        head_sha: sha,
      })),
    ),
  });

const tagRefs = ({ tags }: World): Answer =>
  answered(
    pipe(
      Rec.toEntries(tags),
      Arr.map(([tag, sha]) => ({ ref: `${TAG_PREFIX}${tag}`, object: { type: "commit", sha } })),
    ),
  );

const releaseOf = ({ releases }: World, tag: string): Answer =>
  pipe(
    Rec.get(releases, decodeURIComponent(tag)),
    Option.match({
      onNone: () => GITHUB_MISSING,
      onSome: (assets) =>
        answered({
          assets: pipe(
            Rec.toEntries(assets),
            Arr.map(([name, state]) => ({ name, state })),
          ),
        }),
    }),
  );

/** @hime5 msch.test.publish-flow.readers */
const READERS: Readonly<Record<string, (world: World, rest: string) => Answer>> = {
  "commits/main": ({ head }) => printed(`${head}\n`),
  "git/matching-refs/tags": tagRefs,
  "actions/workflows/publish.yml/runs?": publishRunsOf,
  "actions/workflows/verify.yml/runs?head_sha=": verifyRunsOf,
  "actions/runs/": verdictOf,
  "releases/tags/": releaseOf,
};

const read = (world: World, path: string): Answer =>
  pipe(
    Rec.toEntries(READERS),
    Arr.map(([prefix, reader]) => Option.map(after(prefix, path), (rest) => reader(world, rest))),
    Arr.getSomes,
    Arr.head,
    Option.getOrElse(() => GITHUB_MISSING),
  );

const written = (world: World, path: string, args: readonly string[]): Option.Option<World> => {
  if (path === "actions/workflows/publish.yml/dispatches") {
    const directory = firstAfter("inputs[workspace]=", args);
    return Option.some({ ...world, dispatched: [...world.dispatched, directory] });
  }
  if (path === "git/refs") {
    const tag = firstAfter(`ref=${TAG_PREFIX}`, args);
    return Option.some({ ...world, tags: { ...world.tags, [tag]: firstAfter("sha=", args) } });
  }
  return Option.none();
};

const fileNames = (words: readonly string[]): readonly string[] =>
  pipe(
    words,
    Arr.takeWhile((word) => word !== "--repo"),
    Arr.map((file) => Arr.lastNonEmpty(Str.split(file, "/"))),
  );

const uploadedOf = (names: readonly string[], uploads: World["uploads"]): Assets =>
  pipe(
    names,
    Arr.map((name, index): readonly [string, Assets[string]] => {
      if (uploads === "one" && index > HEAD_INDEX) {
        return [name, "starter"];
      }
      return [name, "uploaded"];
    }),
    Rec.fromEntries,
  );

const releaseCommand = (
  world: World,
  [command = "", tag = "", ...rest]: readonly string[],
): readonly [Answer, World] => {
  const names = fileNames(rest);
  const breaks = world.uploads === "one" && Arr.isReadonlyArrayNonEmpty(names);
  if (breaks && command === "create") {
    return [{ code: FAILURE, stdout: "HTTP 502" }, world];
  }
  const before = Option.getOrElse(Rec.get(world.releases, tag), (): Assets => ({}));
  const assets = { ...before, ...uploadedOf(names, world.uploads) };
  const left = { ...world, releases: { ...world.releases, [tag]: assets } };
  if (breaks) {
    return [{ code: FAILURE, stdout: "HTTP 502" }, left];
  }
  return [printed(""), left];
};

const github = (state: Ref.Ref<World>, args: readonly string[]): Effect.Effect<Answer> =>
  Ref.modify(state, (world) => {
    const [subject, ...words] = args;
    if (subject === "release") {
      return releaseCommand(world, words);
    }
    const path = firstAfter(API, args);
    return Option.match(written(world, path, args), {
      onNone: () => [read(world, path), world],
      onSome: (changed) => [answered({ workflow_run_id: FAKE_PID, html_url: path }), changed],
    });
  });

const taskGraph = ({ tasks }: World): Answer =>
  answered({
    workspaceRoot: ".",
    tasks: pipe(
      Rec.toEntries(tasks),
      Arr.flatMap(([directory, names]) =>
        pipe(
          names,
          Arr.map((name): readonly [string, unknown] => [
            `${directory}#${name}`,
            { package: directory, name },
          ]),
        ),
      ),
      Rec.fromEntries,
    ),
  });

const builtHere = (commit: string): Source => ({
  repository: REPOSITORY,
  commit,
  provenance: "shown",
});

/** @hime5 msch.test.publish-flow.packed */
const Packed = Schema.fromJsonString(
  Schema.Struct({ name: Schema.String, version: Schema.String }),
);

const accepted = (
  world: World,
  { name, version }: typeof Packed.Type,
): readonly [Answer, World] => {
  const versions = Option.getOrElse(Rec.get(world.npm, name), () => ({}));
  if (Arr.contains(world.refused, name) || Rec.has(versions, version)) {
    return [{ code: FAILURE, stdout: "E403" }, world];
  }
  const added = { ...versions, [version]: builtHere(world.head) };
  return [printed(""), { ...world, npm: { ...world.npm, [name]: added } }];
};

const publishing = ({ state, fs }: Fakes, directory: string): Effect.Effect<Answer> =>
  fs.readFileString(`${directory}/package.json`).pipe(
    Effect.flatMap(Schema.decodeEffect(Packed)),
    Effect.flatMap((packed) => Ref.modify(state, (world) => accepted(world, packed))),
    Effect.orDie,
  );

/** @hime5 msch.test.publish-flow.runtime */
const RUNTIME = jsonOf({ name: "node", version: "26.0.0" });

const installing = ({ fs }: Fakes, directory: string): Effect.Effect<Answer> => {
  const runtime = `${directory}/node_modules/node`;
  return fs
    .makeDirectory(runtime, { recursive: true })
    .pipe(
      Effect.andThen(fs.writeFileString(`${runtime}/package.json`, RUNTIME)),
      Effect.as(printed("")),
      Effect.orDie,
    );
};

const vitePlus = (
  fakes: Fakes,
  [command]: readonly string[],
  directory: string,
): Effect.Effect<Answer> => {
  if (command === "install") {
    return installing(fakes, directory);
  }
  return fakes.state.pipe(Ref.get, Effect.map(taskGraph));
};

const packing = (words: readonly string[], directory: string): ChildProcess.Command => {
  const tarball = Option.getOrElse(Arr.last(words), () => "");
  return ChildProcess.make("tar", [
    "-czf",
    tarball,
    "--transform",
    "s,^,package/,",
    "-C",
    directory,
    "package.json",
  ]);
};

/** @hime5 msch.test.publish-flow.fakes */
interface Fakes {
  readonly state: Ref.Ref<World>;
  readonly fs: FileSystem.FileSystem;
  readonly real: ChildProcessSpawner.ChildProcessSpawner["Service"];
}

const fileAt = ({ real }: Fakes, path: string): Effect.Effect<Answer> => {
  const [file, revision = ""] = Str.split(path, "?ref=");
  return real
    .string(ChildProcess.make("git", ["show", `${revision}:${file}`]))
    .pipe(
      Effect.map(Option.liftPredicate(Str.isNonEmpty)),
      Effect.map(Option.match({ onNone: () => GITHUB_MISSING, onSome: printed })),
      Effect.orDie,
    );
};

const isStandard = Predicate.isTagged("StandardCommand");

const wordsOf = ({ args }: ChildProcess.StandardCommand): readonly string[] =>
  pipe(
    args,
    Arr.filter((word): word is string => Predicate.isString(word)),
  );

const hosted = (fakes: Fakes, words: readonly string[]): Effect.Effect<Answer> => {
  const file = firstAfter(`${API}contents/`, words);
  if (Str.isEmpty(file)) {
    return github(fakes.state, words);
  }
  return fileAt(fakes, file);
};

const fakeOf = (
  fakes: Fakes,
  command: ChildProcess.Command,
): Option.Option<Effect.Effect<Answer>> => {
  if (!isStandard(command)) {
    return Option.none();
  }
  const words = wordsOf(command);
  const directory = command.options.cwd ?? ".";
  if (command.command === "npm") {
    return Option.some(publishing(fakes, directory));
  }
  if (command.command === "vp") {
    return Option.some(vitePlus(fakes, words, directory));
  }
  return Option.liftPredicate(hosted(fakes, words), () => command.command === "gh");
};

const spawnerOf = (fakes: Fakes): ChildProcessSpawner.ChildProcessSpawner["Service"] =>
  ChildProcessSpawner.make((command) => {
    if (isStandard(command) && command.command === "vp" && command.args[HEAD_INDEX] === "pm") {
      return fakes.real.spawn(packing(wordsOf(command), command.options.cwd ?? "."));
    }
    return Option.match(fakeOf(fakes, command), {
      onNone: () => fakes.real.spawn(command),
      onSome: Effect.map(handleOf),
    });
  });

const statementOf = ({ repository, commit }: Source): string => {
  const uri = `git+https://github.com/${repository}@refs/heads/main`;
  const resolvedDependencies = [{ uri, digest: { gitCommit: commit } }];
  return btoa(jsonOf({ predicate: { buildDefinition: { resolvedDependencies } } }));
};

const missing = (): Response => new Response("", { status: NOT_FOUND });

const versionsOf = (world: World, name: string): Readonly<Record<string, Source>> =>
  Option.getOrElse(Rec.get(world.npm, name), () => ({}));

const attestationOf = (world: World, spec: string): Response => {
  const [scope, rest = ""] = Str.split(spec, "/");
  const [name, version = ""] = Str.split(rest, "@");
  return pipe(
    Rec.get(versionsOf(world, `${scope}/${name}`), version),
    Option.filter(({ provenance }) => provenance === "shown"),
    Option.match({
      onNone: missing,
      onSome: (source) => {
        const bundle = { dsseEnvelope: { payload: statementOf(source) } };
        return Response.json({ attestations: [{ predicateType: SLSA, bundle }] });
      },
    }),
  );
};

const distOf = ({ provenance }: Source): unknown => {
  if (provenance === "none") {
    return {};
  }
  return { attestations: { provenance: { predicateType: SLSA } } };
};

const manifestsOf = (world: World, name: string): Readonly<Record<string, unknown>> =>
  Rec.map(versionsOf(world, name), (source, version) => ({
    name,
    version,
    repository: { type: "git", url: `git+https://github.com/${source.repository}.git` },
    dist: distOf(source),
  }));

const packageOf = (world: World, path: string): Response => {
  const [scope, name = "", version = ""] = Str.split(path, "/");
  const versions = manifestsOf(world, `${scope}/${name}`);
  if (Str.isEmpty(version)) {
    return Response.json({ versions });
  }
  return pipe(
    Rec.get(versions, version),
    Option.match({ onNone: missing, onSome: (manifest) => Response.json(manifest) }),
  );
};

const respond = (world: World, url: string): Response =>
  Option.match(after(ATTESTATIONS, url), {
    onNone: () => {
      const path = Str.slice(REGISTRY.length)(url);
      return packageOf(world, Arr.headNonEmpty(Str.split(path, "?")));
    },
    onSome: (spec) => attestationOf(world, spec),
  });

const registryOf = (state: Ref.Ref<World>): HttpClient.HttpClient =>
  HttpClient.make((request: HttpClientRequest.HttpClientRequest) =>
    Ref.get(state).pipe(
      Effect.map((world) => respond(world, decodeURIComponent(request.url))),
      Effect.map((response) => HttpClientResponse.fromWeb(request, response)),
    ),
  );

const git = Effect.fn(function* git(args: readonly string[]) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const identity = ["-c", "user.name=msch", "-c", "user.email=msch@example.invalid"];
  const output = yield* spawner.string(ChildProcess.make("git", [...identity, ...args]));
  return Str.trim(output);
});

const write = Effect.fn(function* write(file: string, text: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* fs.makeDirectory(path.dirname(file), { recursive: true });
  yield* fs.writeFileString(file, text);
});

const committed = Effect.fn(function* committed(message: string, files: Files) {
  yield* Effect.forEach(Rec.toEntries(files), ([file, text]) => write(file, text), {
    concurrency: 1,
    discard: true,
  });
  yield* git(["add", "-A"]);
  yield* git(["commit", "-qm", message]);
  return yield* git(["rev-parse", "HEAD"]);
});

/** @hime5 msch.test.publish-flow.enter-repository */
const enterRepository = Effect.acquireRelease(
  Effect.gen(function* enter() {
    const fs = yield* FileSystem.FileSystem;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "msch-publish-" });
    const before = process.cwd();
    process.chdir(root);
    return before;
  }),
  (before) =>
    Effect.sync(() => {
      process.chdir(before);
    }),
);

const kitAt = (version: string): Files => ({
  [`${KIT}/package.json`]: jsonOf({ name: KIT_PACKAGE, version }),
});

const nativeKitAt = (version: string): Files => ({
  [`${KIT}/package.json`]: jsonOf({
    name: KIT_PACKAGE,
    version,
    native: { binary: "kit", targets: ["linux-x64-gnu"] },
  }),
});

const cliAt = (version: string): Files => ({
  [`${CLI}/package.json`]: jsonOf({
    name: CLI_PACKAGE,
    version,
    dependencies: { [KIT_PACKAGE]: "workspace:*" },
  }),
});

const appAt = (version: string): Files => ({
  [`${APP}/package.json`]: jsonOf({ name: "@acme/app", version, private: true }),
});

/** @hime5 msch.test.publish-flow.released */
const released = Effect.gen(function* release() {
  yield* enterRepository;
  yield* git(["init", "-q", "-b", "main"]);
  const head = yield* committed("chore: start", {
    "package.json": '{"name":"tools","private":true}',
    "pnpm-workspace.yaml": "packages:\n  - libs/*\n",
    ...kitAt("1.0.0"),
    ...cliAt("1.0.0"),
    ...appAt("1.0.0"),
  });
  return {
    head,
    verify: { [head]: ["success"] },
    runs: [],
    tags: { "kit-v1.0.0": head, "cli-v1.0.0": head, "app-v1.0.0": head },
    npm: {
      [KIT_PACKAGE]: { "1.0.0": builtHere(head) },
      [CLI_PACKAGE]: { "1.0.0": builtHere(head) },
    },
    dispatched: [],
    releases: {},
    tasks: { [KIT]: ["build"], [CLI]: ["build"], [APP]: ["build"] },
    uploads: "all",
    assetsCommit: "",
    refused: [],
  } satisfies World;
});

const pushed = Effect.fn(function* pushed(world: World, message: string, files: Files) {
  const head = yield* committed(message, files);
  return { ...world, head, verify: { ...world.verify, [head]: ["success"] } } satisfies World;
});

/** @hime5 msch.test.publish-flow.fix */
const FIX: Files = { [`${KIT}/src/index.ts`]: "export const kit = 2;\n" };

/** @hime5 msch.test.publish-flow.feature */
const FEATURE: Files = { [`${KIT}/src/index.ts`]: "export const kit = 3;\n" };

/** @hime5 msch.test.publish-flow.docs */
const DOCS: Files = { "README.md": "# tools\n" };

/** @hime5 msch.test.publish-flow.waiting */
const waiting = Effect.gen(function* wait() {
  const world = yield* released;
  const fixed = yield* pushed(world, "fix(kit): count right", FIX);
  return yield* pushed(fixed, "chore(release): raise", kitAt("1.0.1"));
});

const withKit = (world: World, versions: Readonly<Record<string, Source>>): World => ({
  ...world,
  npm: { ...world.npm, [KIT_PACKAGE]: { ...world.npm[KIT_PACKAGE], ...versions } },
});

const withRun =
  (world: World) =>
  (conclusion: string, sha: string): World => ({
    ...world,
    runs: [{ directory: KIT, status: "completed", conclusion: Option.some(conclusion), sha }],
  });

const withVerify =
  (world: World) =>
  (conclusions: readonly string[]): World => ({
    ...world,
    verify: { ...world.verify, [world.head]: conclusions },
  });

const instantClock = (clock: Clock.Clock): Clock.Clock => ({
  currentTimeMillis: clock.currentTimeMillis,
  currentTimeMillisUnsafe: () => clock.currentTimeMillisUnsafe(),
  currentTimeNanos: clock.currentTimeNanos,
  currentTimeNanosUnsafe: () => clock.currentTimeNanosUnsafe(),
  monotonicTimeNanos: clock.monotonicTimeNanos,
  monotonicTimeNanosUnsafe: () => clock.monotonicTimeNanosUnsafe(),
  sleep: () => Effect.void,
});

const environmentOf = ({ head, assetsCommit }: World): ConfigProvider.ConfigProvider =>
  ConfigProvider.fromEnvRecord({
    GITHUB_REPOSITORY: REPOSITORY,
    GITHUB_SHA: head,
    GITHUB_OUTPUT: ".git/outputs",
    GH_TOKEN: "token",
    ASSETS_COMMIT: assetsCommit,
  });

const onWorld = Effect.fn(function* onWorld<Value, Failure, Needs>(
  world: World,
  effect: Effect.Effect<Value, Failure, Needs>,
) {
  const real = yield* ChildProcessSpawner.ChildProcessSpawner;
  const fs = yield* FileSystem.FileSystem;
  const clock = yield* Clock.Clock;
  const state = yield* Ref.make(world);
  const exit = yield* effect.pipe(
    Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawnerOf({ state, fs, real })),
    Effect.provideService(HttpClient.HttpClient, registryOf(state)),
    Effect.provideService(Clock.Clock, instantClock(clock)),
    Effect.provideService(ConfigProvider.ConfigProvider, environmentOf(world)),
    Effect.exit,
  );
  const left = yield* Ref.get(state);
  return { exit, left };
});

const dispatchedIn = Effect.fn(function* dispatchedIn(world: World) {
  const { exit, left } = yield* onWorld(world, dispatchPending("main"));
  return Exit.match(exit, {
    onFailure: (cause): unknown => cause,
    onSuccess: (): unknown => left.dispatched,
  });
});

const plannedIn = Effect.fn(function* plannedIn(world: World, directory: string) {
  const { exit } = yield* onWorld(world, planOf(directory));
  return Exit.match(exit, {
    onFailure: (cause): unknown => cause,
    onSuccess: ({ npm, release, tagged }): unknown => ({ npm, release, tagged }),
  });
});

const builtIn = Effect.fn(function* builtIn(world: World, directory: string) {
  const { exit } = yield* onWorld(world, planOf(directory));
  return Exit.match(exit, {
    onFailure: (cause): unknown => cause,
    onSuccess: ({ release, builds, commit }): unknown => ({
      release,
      builds: builds.length,
      commit,
    }),
  });
});

const raisedIn = Effect.fn(function* raisedIn(world: World) {
  const { exit } = yield* onWorld(world, raisesAt(world.head));
  return Exit.match(exit, {
    onFailure: (cause): unknown => cause,
    onSuccess: (raises): unknown =>
      pipe(
        raises,
        Arr.map(({ name, from, to }) => `${name} ${from} ${to}`),
      ),
  });
});

const releasedIn = Effect.fn(function* releasedIn(world: World, directory: string) {
  const { exit, left } = yield* onWorld(world, publishRelease(directory));
  return { failed: Exit.isFailure(exit), tags: left.tags };
});

const uploadedIn = Effect.fn(function* uploadedIn(world: World, directory: string) {
  const { exit, left } = yield* onWorld(world, publishRelease(directory));
  return { failed: Exit.isFailure(exit), left };
});

/** @hime5 msch.test.publish-flow.one-at-a-time */
const ONE_AT_A_TIME = { concurrency: 1 };

/** @hime5 msch.test.publish-flow.idle */
const IDLE = { npm: false, release: false, tagged: true };

/** @hime5 msch.test.publish-flow.goes-to-npm */
const GOES_TO_NPM = { npm: true, release: false, tagged: false };

/** @hime5 msch.test.publish-flow.gets-its-tag */
const GETS_ITS_TAG = { npm: false, release: false, tagged: false };

/** @hime5 msch.test.publish-flow.starts-verified */
const startsVerified = Effect.gen(function* startVerified() {
  const world = yield* waiting;
  const histories = [
    ["success"],
    [],
    ["failure"],
    ["cancelled"],
    ["failure", "success"],
    ["cancelled", "success"],
  ];
  const worlds = pipe(histories, Arr.map(withVerify(world)));
  const dispatched = yield* Effect.forEach(worlds, dispatchedIn, ONE_AT_A_TIME);
  const passed = yield* plannedIn(world, KIT);
  const cancelled = yield* plannedIn(withVerify(world)(["cancelled"]), KIT);

  expect({ dispatched, passed, cancelled }).toStrictEqual({
    dispatched: [[KIT], [], [], [], [], [KIT]],
    passed: GOES_TO_NPM,
    cancelled: IDLE,
  });
});

/** @hime5 msch.test.publish-flow.raises-outgrown */
const raisesOutgrown = Effect.gen(function* raiseOutgrown() {
  const world = yield* waiting;
  const enough = yield* raisedIn(world);
  const outgrown = yield* pushed(world, "feat(kit): add a count", FEATURE);
  const held = yield* dispatchedIn(outgrown);
  const planned = yield* plannedIn(outgrown, KIT);
  const raised = yield* raisedIn(outgrown);
  const merged = yield* pushed(outgrown, "chore(release): raise", kitAt("1.1.0"));
  const again = yield* raisedIn(merged);
  const dispatched = yield* dispatchedIn(merged);

  expect({ enough, held, planned, raised, again, dispatched }).toStrictEqual({
    enough: [],
    held: [],
    planned: IDLE,
    raised: [`${KIT_PACKAGE} 1.0.1 1.1.0`],
    again: [],
    dispatched: [KIT],
  });
});

/** @hime5 msch.test.publish-flow.raises-behind */
const raisesBehind = Effect.gen(function* raiseBehind() {
  const world = yield* released;
  const elsewhere: Source = { ...builtHere(world.head), repository: ELSEWHERE };
  const behind: World = {
    ...world,
    tags: { "cli-v1.0.0": world.head, "app-v1.0.0": world.head },
    npm: { ...world.npm, [KIT_PACKAGE]: { "1.2.0": elsewhere } },
  };
  const dispatched = yield* dispatchedIn(behind);
  const raised = yield* raisedIn(behind);

  expect({ dispatched, raised }).toStrictEqual({
    dispatched: [],
    raised: [`${KIT_PACKAGE} 1.0.0 1.2.1`],
  });
});

/** @hime5 msch.test.publish-flow.cli-source */
const CLI_SOURCE: Files = { [`${CLI}/src/index.ts`]: "export const cli = 2;\n" };

/** @hime5 msch.test.publish-flow.both-changed */
const BOTH_CHANGED: Files = { ...FIX, ...CLI_SOURCE };

/** @hime5 msch.test.publish-flow.enter-shallow-clone */
const enterShallowClone = Effect.gen(function* enterClone() {
  const origin = process.cwd();
  yield* enterRepository;
  yield* git(["clone", "-q", "--depth", "1", `file://${origin}`, "."]);
});

/** @hime5 msch.test.publish-flow.raises-split-off */
const raisesSplitOff = Effect.gen(function* raiseSplitOff() {
  const start = yield* released;
  const world = yield* pushed(start, "fix: count right", BOTH_CHANGED);
  const elsewhere: Source = { ...builtHere(start.head), repository: ELSEWHERE };
  const out = { "1.0.0": elsewhere };
  yield* enterShallowClone;
  const raised = yield* raisedIn({
    ...world,
    tags: {},
    npm: { [KIT_PACKAGE]: out, [CLI_PACKAGE]: out },
  });

  expect(raised).toStrictEqual([`${CLI_PACKAGE} 1.0.0 1.0.1`, `${KIT_PACKAGE} 1.0.0 1.0.1`]);
});

/** @hime5 msch.test.publish-flow.later-commits */
const LATER_COMMITS = 64;

const mergedFrom = Effect.fn(function* mergedFrom(branch: string, world: World) {
  yield* git(["switch", "-q", "-C", branch]);
  yield* pushed(world, "feat(kit): count further", FEATURE);
  yield* Effect.replicateEffect(
    git(["commit", "-q", "--allow-empty", "-m", "docs: explain"]),
    LATER_COMMITS,
    { discard: true },
  );
  yield* git(["switch", "-q", "main"]);
  yield* git(["merge", "-q", "--no-ff", "-m", "docs: merge", branch]);
});

const raisesFarBack = Effect.fn(function* raiseFarBack(branch: string) {
  const start = yield* released;
  const { head } = yield* pushed(start, "feat(cli): start", CLI_SOURCE);
  const resting = {
    ...start,
    tags: { ...start.tags, "cli-v1.0.0": head },
    npm: { ...start.npm, [CLI_PACKAGE]: { "1.0.0": builtHere(head) } },
  };
  yield* mergedFrom(branch, resting);
  const world = yield* pushed(resting, "docs: explain", DOCS);
  yield* enterShallowClone;
  const raised = yield* raisedIn(world);

  expect(raised).toStrictEqual([`${KIT_PACKAGE} 1.0.0 1.1.0`]);
});

/** @hime5 msch.test.publish-flow.moved-fix */
const MOVED_FIX: Files = { [`${KIT}/tests/index.ts`]: "export const kit = 2;\n" };

/** @hime5 msch.test.publish-flow.japanese */
const JAPANESE: Files = { [`${KIT}/src/数え方.ts`]: "export const kit = 3;\n" };

const raisesKitFor = Effect.fn(function* raiseKitFor(gone: readonly string[], files: Files) {
  const start = yield* released;
  const { head } = yield* pushed(start, "fix(kit): count right", FIX);
  const resting = {
    ...start,
    tags: { ...start.tags, "kit-v1.0.0": head },
    npm: { ...start.npm, [KIT_PACKAGE]: { "1.0.0": builtHere(head) } },
  };
  yield* git(["rm", "-q", "--ignore-unmatch", "--", ...gone]);
  const changed = yield* pushed(resting, "fix(kit): count again", files);
  const raised = yield* raisedIn(changed);

  expect(raised).toStrictEqual([`${KIT_PACKAGE} 1.0.0 1.0.1`]);
});

/** @hime5 msch.test.publish-flow.half-published */
const halfPublished = Effect.gen(function* publishHalf() {
  const world = yield* released;
  const fixed = yield* pushed(world, "fix(kit): count right", FIX);
  const raised = yield* pushed(fixed, "chore(release): raise", nativeKitAt("1.0.1"));
  const native = { "1.0.1": builtHere(raised.head) };
  return { ...raised, npm: { ...raised.npm, [NATIVE_PACKAGE]: native } } satisfies World;
});

/** @hime5 msch.test.publish-flow.follows-natives */
const followsNatives = Effect.gen(function* followNatives() {
  const half = yield* halfPublished;
  const documented = yield* pushed(half, "docs: explain", DOCS);
  const same = yield* dispatchedIn(documented);
  const changed = yield* pushed(documented, "fix(kit): count again", FEATURE);
  const other = yield* dispatchedIn(changed);
  const planned = yield* plannedIn(changed, KIT);
  const next = yield* raisedIn(changed);

  expect({ same, other, planned, next }).toStrictEqual({
    same: [KIT],
    other: [],
    planned: IDLE,
    next: [`${KIT_PACKAGE} 1.0.1 1.0.2`],
  });
});

/** @hime5 msch.test.publish-flow.tags-provenance */
const tagsProvenance = Effect.gen(function* tagProvenance() {
  const world = yield* waiting;
  const out = withKit(world, { "1.0.1": builtHere(world.head) });
  const later = yield* pushed(out, "docs: explain", DOCS);
  const late = withKit(later, { "1.0.1": { ...builtHere(world.head), provenance: "late" } });
  const named = yield* releasedIn(later, KIT);
  const unnamed = yield* releasedIn(late, KIT);

  expect({ named, unnamed }).toStrictEqual({
    named: { failed: false, tags: { ...later.tags, "kit-v1.0.1": world.head } },
    unnamed: { failed: true, tags: later.tags },
  });
});

/** @hime5 msch.test.publish-flow.tags-older */
const tagsOlder = Effect.gen(function* tagOlder() {
  const world = yield* waiting;
  const built = builtHere(world.head);
  const shown = withKit(world, { "0.9.0": built, "1.0.1": built });
  const late = withKit(shown, { "0.9.0": { ...built, provenance: "late" } });
  const named = yield* releasedIn(shown, KIT);
  const unnamed = yield* releasedIn(late, KIT);
  const tags = { ...world.tags, "kit-v1.0.1": world.head };

  expect({ named, unnamed }).toStrictEqual({
    named: { failed: false, tags: { ...tags, "kit-v0.9.0": world.head } },
    unnamed: { failed: false, tags },
  });
});

/** @hime5 msch.test.publish-flow.waits-for-provenance */
const waitsForProvenance = Effect.gen(function* waitForProvenance() {
  const world = yield* waiting;
  const raised = yield* pushed(world, "chore(release): raise", cliAt("1.0.1"));
  const late = withKit(raised, { "1.0.1": { ...builtHere(world.head), provenance: "late" } });
  const dispatched = yield* dispatchedIn(late);
  const kit = yield* plannedIn(late, KIT);
  const cli = yield* plannedIn(late, CLI);
  const raises = yield* raisedIn(late);

  expect({ dispatched, kit, cli, raises }).toStrictEqual({
    dispatched: [KIT],
    kit: GETS_ITS_TAG,
    cli: IDLE,
    raises: [],
  });
});

/** @hime5 msch.test.publish-flow.leaves-foreign */
const leavesForeign = Effect.gen(function* leaveForeign() {
  const world = yield* waiting;
  const foreign = withKit(world, {
    "0.9.0": { ...builtHere(world.head), provenance: "none" },
    "1.0.1": { ...builtHere(world.head), repository: ELSEWHERE },
  });
  const dispatched = yield* dispatchedIn(foreign);
  const planned = yield* plannedIn(foreign, KIT);
  const tagged = yield* releasedIn(foreign, KIT);

  expect({ dispatched, planned, tagged }).toStrictEqual({
    dispatched: [],
    planned: IDLE,
    tagged: { failed: false, tags: foreign.tags },
  });
});

/** @hime5 msch.test.publish-flow.waits-for-dependency */
const waitsForDependency = Effect.gen(function* waitForDependency() {
  const world = yield* waiting;
  const both = yield* pushed(world, "chore(release): raise", cliAt("1.0.1"));
  const dispatched = yield* dispatchedIn(both);
  const planned = yield* plannedIn(both, CLI);

  expect({ dispatched, planned }).toStrictEqual({ dispatched: [KIT], planned: IDLE });
});

/** @hime5 msch.test.publish-flow.starts-once */
const startsOnce = Effect.gen(function* startOnce() {
  const world = yield* waiting;
  const ended = withRun(world);
  const worlds = [
    ended("failure", world.head),
    ended("cancelled", world.head),
    ended("timed_out", world.head),
    ended("success", world.head),
    ended("failure", "older"),
  ];
  const dispatched = yield* Effect.forEach(worlds, dispatchedIn, ONE_AT_A_TIME);

  expect(dispatched).toStrictEqual([[], [], [], [KIT], [KIT]]);
});

/** @hime5 msch.test.publish-flow.tags-private */
const tagsPrivate = Effect.gen(function* tagPrivate() {
  const world = yield* released;
  const raised = yield* pushed(world, "feat(app): show counts", appAt("1.1.0"));
  const dispatched = yield* dispatchedIn(raised);
  const planned = yield* plannedIn(raised, APP);
  const tagged = yield* releasedIn(raised, APP);

  expect({ dispatched, planned, tagged }).toStrictEqual({
    dispatched: [APP],
    planned: GETS_ITS_TAG,
    tagged: { failed: false, tags: { ...raised.tags, "app-v1.1.0": raised.head } },
  });
});

const withRuns =
  (world: World) =>
  (runs: readonly PublishRun[]): World => ({ ...world, runs });

/** @hime5 msch.test.publish-flow.starts-after-older */
const startsAfterOlder = Effect.gen(function* startAfterOlder() {
  const world = yield* waiting;
  const ended = (conclusion: string): PublishRun => ({
    directory: KIT,
    status: "completed",
    conclusion: Option.some(conclusion),
    sha: world.head,
  });
  const going: PublishRun = {
    ...ended(""),
    status: "in_progress",
    conclusion: Option.none(),
  };
  const histories = [
    [going],
    [{ ...going, sha: "older" }],
    [ended("success"), ended("cancelled")],
    [ended("success"), ended("failure")],
    [ended("failure"), ended("success")],
  ];
  const worlds = pipe(histories, Arr.map(withRuns(world)));
  const dispatched = yield* Effect.forEach(worlds, dispatchedIn, ONE_AT_A_TIME);

  expect(dispatched).toStrictEqual([[], [KIT], [KIT], [KIT], []]);
});

/** @hime5 msch.test.publish-flow.app-tag */
const APP_TAG = "app-v1.1.0";

/** @hime5 msch.test.publish-flow.builds */
const BUILDS = ["build", "release:linux", "release:macos"];

/** @hime5 msch.test.publish-flow.builds-app */
const buildsApp = Effect.gen(function* buildApp() {
  const world = yield* released;
  const raised = yield* pushed(world, "feat(app): show counts", appAt("1.1.0"));
  return { ...raised, tasks: { ...raised.tasks, [APP]: BUILDS } } satisfies World;
});

/** @hime5 msch.test.publish-flow.complete */
const COMPLETE: Assets = { "app-linux": "uploaded", "app-macos": "uploaded" };

/** @hime5 msch.test.publish-flow.built-app */
const builtApp = Effect.gen(function* builtApplication() {
  const world = yield* buildsApp;
  yield* write(`${APP}/release-assets/app-linux`, "linux");
  yield* write(`${APP}/release-assets/app-macos`, "macos");
  return world;
});

/** @hime5 msch.test.publish-flow.refuses-other-assets */
const refusesOtherAssets = Effect.gen(function* refuseOtherAssets() {
  const world = yield* builtApp;
  const tagged: World = { ...world, tags: { ...world.tags, [APP_TAG]: world.head } };
  const commits = ["older", world.head, ""];
  const worlds = pipe(
    commits,
    Arr.map((assetsCommit): World => ({ ...tagged, assetsCommit })),
  );
  const uploaded = yield* Effect.forEach(worlds, (one) => uploadedIn(one, APP), ONE_AT_A_TIME);
  const outcomes = pipe(
    uploaded,
    Arr.map(({ failed, left }) => ({ failed, releases: left.releases })),
  );
  const complete = { failed: false, releases: { [APP_TAG]: COMPLETE } };

  expect(outcomes).toStrictEqual([{ failed: false, releases: {} }, complete, complete]);
});

/** @hime5 msch.test.publish-flow.finishes-uploads */
const finishesUploads = Effect.gen(function* finishUploads() {
  const world = yield* builtApp;
  const broken = yield* uploadedIn({ ...world, uploads: "one" }, APP);
  const created = yield* uploadedIn({ ...broken.left, uploads: "all" }, APP);
  const empty: World = { ...world, releases: { [APP_TAG]: {} } };
  const half = yield* uploadedIn({ ...empty, uploads: "one" }, APP);
  const filled = yield* uploadedIn({ ...half.left, uploads: "all" }, APP);

  expect({
    failed: [broken.failed, created.failed, half.failed, filled.failed],
    unfinished: broken.left.releases,
    assets: [created.left.releases[APP_TAG], filled.left.releases[APP_TAG]],
  }).toStrictEqual({
    failed: [true, false, true, false],
    unfinished: {},
    assets: [COMPLETE, COMPLETE],
  });
});

/** @hime5 msch.test.publish-flow.builds-nothing */
const BUILDS_NOTHING = { release: false, builds: 0, commit: "" };

/** @hime5 msch.test.publish-flow.builds-what-is-tagged */
const buildsWhatIsTagged = Effect.gen(function* buildWhatIsTagged() {
  const world = yield* buildsApp;
  const tagged: World = { ...world, tags: { ...world.tags, [APP_TAG]: world.head } };
  const changed = yield* pushed(tagged, "feat(app): show more", {
    [`${APP}/src/index.ts`]: "export const app = 2;\n",
  });
  const withAssets = (assets: Assets): World => ({ ...changed, releases: { [APP_TAG]: assets } });
  const worlds = [world, changed, withAssets({ "app-linux": "starter" }), withAssets(COMPLETE)];
  const built = yield* Effect.forEach(worlds, (one) => builtIn(one, APP), ONE_AT_A_TIME);
  const dispatched = yield* dispatchedIn(changed);
  const all = { release: true, builds: 2, commit: world.head };

  expect({ built, dispatched }).toStrictEqual({
    built: [all, all, all, BUILDS_NOTHING],
    dispatched: [APP],
  });
});

const buildingApp = Effect.fn(function* buildingApp(
  world: World,
  files: Files,
  tasks: readonly string[],
) {
  const declared = pipe(
    tasks,
    Arr.map((name): readonly [string, unknown] => [name, { command: "build" }]),
    Rec.fromEntries,
    jsonOf,
  );
  const config = `export default { run: { tasks: ${declared} } };\n`;
  const next = yield* pushed(world, "feat(app): build it", {
    ...files,
    [`${APP}/vite.config.ts`]: config,
  });
  return { ...next, tasks: { ...next.tasks, [APP]: tasks } } satisfies World;
});

/** @hime5 msch.test.publish-flow.builds-for-linux */
const BUILDS_FOR_LINUX = ["build", "release:linux"];

/** @hime5 msch.test.publish-flow.builds-what-the-tag-declares */
const buildsWhatTheTagDeclares = Effect.gen(function* buildWhatTheTagDeclares() {
  const start = yield* released;
  const added = yield* buildingApp(start, {}, BUILDS);
  const none = yield* builtIn(added, APP);
  const dispatched = yield* dispatchedIn(added);
  const linux = yield* buildingApp(added, appAt("1.1.0"), BUILDS_FOR_LINUX);
  const tagged: World = { ...linux, tags: { ...linux.tags, [APP_TAG]: linux.head } };
  const more = yield* buildingApp(tagged, {}, BUILDS);
  const one = yield* builtIn(more, APP);

  expect({ none, dispatched, one }).toStrictEqual({
    none: BUILDS_NOTHING,
    dispatched: [],
    one: { release: true, builds: 1, commit: linux.head },
  });
});

/** @hime5 msch.test.publish-flow.builds-what-npm-has */
const buildsWhatNpmHas = Effect.gen(function* buildWhatNpmHas() {
  const world = yield* waiting;
  const building: World = { ...world, tasks: { ...world.tasks, [KIT]: BUILDS } };
  const going = yield* builtIn(building, KIT);
  const out = withKit(building, { "1.0.1": builtHere(world.head) });
  const changed = yield* pushed(out, "feat(kit): add a count", FEATURE);
  const shown = yield* builtIn(changed, KIT);
  const hidden = withKit(changed, { "1.0.1": { ...builtHere(world.head), provenance: "late" } });
  const late = yield* builtIn(hidden, KIT);

  expect({ going, shown, late }).toStrictEqual({
    going: { release: true, builds: 2, commit: world.head },
    shown: { release: true, builds: 2, commit: world.head },
    late: BUILDS_NOTHING,
  });
});

/** @hime5 msch.test.publish-flow.mac-package */
const MAC_PACKAGE = "@acme/kit-darwin-arm64";

/** @hime5 msch.test.publish-flow.windows-package */
const WINDOWS_PACKAGE = "@acme/kit-win32-arm64-msvc";

/** @hime5 msch.test.publish-flow.two-natives */
const TWO_NATIVES: Files = {
  ".gitignore": "native/\nnpm/\n",
  [`${KIT}/package.json`]: jsonOf({
    name: KIT_PACKAGE,
    version: "1.0.1",
    engines: { node: ">=26" },
    native: { binary: "kit", targets: ["darwin-arm64", "win32-arm64-msvc"] },
  }),
};

const publishedIn = Effect.fn(function* publishedIn(world: World, directory: string) {
  yield* write(`${directory}/native/release/kit.darwin-arm64.node`, world.head);
  yield* write(`${directory}/native/release/kit.win32-arm64-msvc.node`, world.head);
  const { exit, left } = yield* onWorld(world, publishToNpm(directory));
  yield* git(["reset", "-q", "--hard"]);
  return { failed: Exit.isFailure(exit), left };
});

const commitsOf = ({ npm }: World, version: string): Readonly<Record<string, string>> =>
  pipe(
    npm,
    Rec.map((versions) => Rec.get(versions, version)),
    Rec.getSomes,
    Rec.map(({ commit }) => commit),
  );

/** @hime5 msch.test.publish-flow.breaks-off */
const breaksOff = Effect.gen(function* breakOff() {
  const world = yield* released;
  const fixed = yield* pushed(world, "fix(kit): count right", FIX);
  const raised = yield* pushed(fixed, "chore(release): raise", TWO_NATIVES);
  const { failed, left } = yield* publishedIn({ ...raised, refused: [WINDOWS_PACKAGE] }, KIT);

  expect({ failed, commits: commitsOf(left, "1.0.1") }).toStrictEqual({
    failed: true,
    commits: { [MAC_PACKAGE]: raised.head },
  });

  return { ...left, refused: [] } satisfies World;
});

/** @hime5 msch.test.publish-flow.finishes-natives */
const finishesNatives = Effect.gen(function* finishNatives() {
  const half = yield* breaksOff;
  const documented = yield* pushed(half, "docs: explain", DOCS);
  const { failed, left } = yield* publishedIn(documented, KIT);

  expect({ failed, commits: commitsOf(left, "1.0.1") }).toStrictEqual({
    failed: false,
    commits: {
      [KIT_PACKAGE]: documented.head,
      [MAC_PACKAGE]: half.head,
      [WINDOWS_PACKAGE]: documented.head,
    },
  });
});

/** @hime5 msch.test.publish-flow.refuses-other-natives */
const refusesOtherNatives = Effect.gen(function* refuseOtherNatives() {
  const half = yield* breaksOff;
  const changed = yield* pushed(half, "fix(kit): count again", FEATURE);
  const unseen: World = { ...changed, npm: { ...changed.npm, [MAC_PACKAGE]: {} } };
  const planned = yield* plannedIn(unseen, KIT);
  const { failed, left } = yield* publishedIn(changed, KIT);

  expect({ planned, failed, commits: commitsOf(left, "1.0.1") }).toStrictEqual({
    planned: GOES_TO_NPM,
    failed: true,
    commits: { [MAC_PACKAGE]: half.head },
  });
});

const bundlingCli = (source: string): Files => ({
  [`${CLI}/package.json`]: jsonOf({
    name: CLI_PACKAGE,
    version: "1.0.0",
    devDependencies: { [KIT_PACKAGE]: "workspace:*" },
  }),
  [`${CLI}/src/index.ts`]: source,
  [`${CLI}/src/index.test.ts`]: `import { kit } from "${KIT_PACKAGE}";\n\nkit;\n`,
});

const releasedAt = (world: World, head: string, names: readonly string[]): World => ({
  ...world,
  head,
  verify: { [head]: ["success"] },
  tags: { "kit-v1.0.0": head, "cli-v1.0.0": head, "app-v1.0.0": head },
  npm: Rec.fromIterableWith(names, (name) => [name, { "1.0.0": builtHere(head) }]),
});

const bundledBy = Effect.fn(function* bundledBy(source: string) {
  const world = yield* released;
  const { head } = yield* pushed(world, "chore: start again", bundlingCli(source));
  return releasedAt(world, head, [KIT_PACKAGE, CLI_PACKAGE]);
});

/** @hime5 msch.test.publish-flow.raises-bundling */
const raisesBundling = Effect.gen(function* raiseBundling() {
  const world = yield* bundledBy(`export { kit } from "${KIT_PACKAGE}";\n`);
  const nothing = yield* raisedIn(world);
  const fixed = yield* pushed(world, "fix(kit): count right", FIX);
  const raised = yield* raisedIn(fixed);

  expect({ nothing, raised }).toStrictEqual({
    nothing: [],
    raised: [`${CLI_PACKAGE} 1.0.0 1.0.1`, `${KIT_PACKAGE} 1.0.0 1.0.1`],
  });
});

/** @hime5 msch.test.publish-flow.base */
const BASE = "libs/base";

/** @hime5 msch.test.publish-flow.base-package */
const BASE_PACKAGE = "@acme/base";

/** @hime5 msch.test.publish-flow.raises-through */
const raisesThrough = Effect.gen(function* raiseThrough() {
  const start = yield* bundledBy(`export { kit } from "${KIT_PACKAGE}";\n`);
  const { head } = yield* pushed(start, "chore: start again", {
    [`${BASE}/package.json`]: jsonOf({ name: BASE_PACKAGE, version: "1.0.0" }),
    [`${BASE}/src/index.ts`]: "export const base = 1;\n",
    [`${KIT}/package.json`]: jsonOf({
      name: KIT_PACKAGE,
      version: "1.0.0",
      dependencies: { [BASE_PACKAGE]: "workspace:*" },
    }),
    [`${KIT}/src/index.ts`]: `export { base as kit } from "${BASE_PACKAGE}";\n`,
  });
  const again = releasedAt(start, head, [BASE_PACKAGE, KIT_PACKAGE, CLI_PACKAGE]);
  const world: World = { ...again, tags: { ...again.tags, "base-v1.0.0": head } };
  const fixed = yield* pushed(world, "fix(base): count right", {
    [`${BASE}/src/index.ts`]: "export const base = 2;\n",
  });
  const raised = yield* raisedIn(fixed);

  expect(raised).toStrictEqual([`${BASE_PACKAGE} 1.0.0 1.0.1`, `${CLI_PACKAGE} 1.0.0 1.0.1`]);
});

/** @hime5 msch.test.publish-flow.leaves-version */
const leavesVersion = Effect.gen(function* leaveVersion() {
  const world = yield* bundledBy(`export { kit } from "${KIT_PACKAGE}";\n`);
  const documented = yield* pushed(world, "chore(release): raise", {
    ...kitAt("1.0.1"),
    [`${KIT}/README.md`]: "# kit\n",
  });
  const raised = yield* raisedIn(documented);

  expect(raised).toStrictEqual([]);
});

/** @hime5 msch.test.publish-flow.leaves-testing */
const leavesTesting = Effect.gen(function* leaveTesting() {
  const world = yield* bundledBy("export const cli = 1;\n");
  const fixed = yield* pushed(world, "fix(kit): count right", FIX);
  const raised = yield* raisedIn(fixed);

  expect(raised).toStrictEqual([`${KIT_PACKAGE} 1.0.0 1.0.1`]);
});

/** @hime5 msch.test.publish-flow.leftpad */
interface Leftpad {
  readonly called: string;
  readonly wanted: string;
  readonly locked: string;
  readonly leftpad: string;
  readonly patch: string;
  readonly padding: string;
  readonly tool: string;
}

/** @hime5 msch.test.publish-flow.first-leftpad */
const FIRST_LEFTPAD: Leftpad = {
  called: "leftpad",
  wanted: "",
  locked: "",
  leftpad: "1.0.0",
  patch: "",
  padding: "2.0.0",
  tool: "3.0.0",
};

const leftpadAt = (change: Partial<Leftpad> = {}): Files => {
  const world = { ...FIRST_LEFTPAD, ...change };
  const { called, wanted, locked, leftpad, patch, padding, tool } = world;
  return {
    "pnpm-workspace.yaml": `packages:\n  - libs/*\ncatalog:\n  ${called}: ${wanted}${leftpad}\n`,
    "pnpm-lock.yaml": `lockfileVersion: '9.0'

importers:

  ${CLI}:
    devDependencies:
      ${called}:
        specifier: 'catalog:'
        version: ${locked}${leftpad}${patch}
      tool:
        specifier: ${tool}
        version: ${tool}

  ${APP}:
    devDependencies:
      ${called}:
        specifier: 'catalog:'
        version: ${locked}${leftpad}${patch}

packages:

  leftpad@${leftpad}:
    resolution: {integrity: sha512-leftpad}

  padding@${padding}:
    resolution: {integrity: sha512-padding}

  tool@${tool}:
    resolution: {integrity: sha512-tool}

snapshots:

  leftpad@${leftpad}${patch}:
    dependencies:
      padding: ${padding}

  padding@${padding}: {}

  tool@${tool}: {}
`,
  };
};

const catalogedCli = (sections: Readonly<Record<string, Files>> = {}): string =>
  jsonOf({
    name: CLI_PACKAGE,
    version: "1.0.0",
    devDependencies: { leftpad: "catalog:", tool: FIRST_LEFTPAD.tool },
    ...sections,
  });

/** @hime5 msch.test.publish-flow.bundling */
const BUNDLING = 'export default { pack: { deps: { alwaysBundle: ["leftpad/core"] } } };\n';

const catalogedBy = Effect.fn(function* catalogedBy(source: string, more: Files = {}) {
  const world = yield* released;
  const { head } = yield* pushed(world, "chore: start again", {
    ...leftpadAt(),
    [`${CLI}/package.json`]: catalogedCli(),
    [`${CLI}/src/index.ts`]: source,
    [`${CLI}/src/index.test.ts`]: 'import { pad } from "leftpad";\n\npad;\n',
    ...more,
  });
  return releasedAt(world, head, [KIT_PACKAGE, CLI_PACKAGE]);
});

/** @hime5 msch.test.publish-flow.takes-leftpad */
const TAKES_LEFTPAD = 'export { pad } from "leftpad";\n';

const raisedBy = Effect.fn(function* raisedBy(world: World, change: Partial<Leftpad>) {
  const updated = yield* pushed(world, "fix(deps): raise leftpad", leftpadAt(change));
  return yield* raisedIn(updated);
});

const raisesCliFor = Effect.fn(function* raisesCliFor(change: Partial<Leftpad>) {
  const world = yield* catalogedBy(TAKES_LEFTPAD);
  const nothing = yield* raisedIn(world);
  const raised = yield* raisedBy(world, change);

  expect({ nothing, raised }).toStrictEqual({
    nothing: [],
    raised: [`${CLI_PACKAGE} 1.0.0 1.0.1`],
  });
});

/** @hime5 msch.test.publish-flow.aliased */
const ALIASED = { called: "lefty", wanted: "npm:leftpad@", locked: "leftpad@" };

/** @hime5 msch.test.publish-flow.raises-aliased */
const raisesAliased = Effect.gen(function* raiseAliased() {
  const { called } = ALIASED;
  const world = yield* catalogedBy(`export { pad } from "${called}";\n`, {
    ...leftpadAt(ALIASED),
    [`${CLI}/package.json`]: catalogedCli({ devDependencies: { [called]: "catalog:" } }),
  });
  const raised = yield* raisedBy(world, { ...ALIASED, leftpad: "1.0.1" });

  expect(raised).toStrictEqual([`${CLI_PACKAGE} 1.0.0 1.0.1`]);
});

/** @hime5 msch.test.publish-flow.leaves-peer */
const leavesPeer = Effect.gen(function* leavePeer() {
  const world = yield* catalogedBy(TAKES_LEFTPAD, {
    [`${CLI}/package.json`]: catalogedCli({ peerDependencies: { leftpad: "^1.0.0" } }),
  });
  const raised = yield* raisedBy(world, { leftpad: "1.0.1", padding: "2.0.1" });

  expect(raised).toStrictEqual([]);
});

/** @hime5 msch.test.publish-flow.leaves-tool */
const leavesTool = Effect.gen(function* leaveTool() {
  const world = yield* catalogedBy("export const cli = 1;\n");
  const raised = yield* raisedBy(world, { leftpad: "1.0.1", padding: "2.0.1" });

  expect(raised).toStrictEqual([]);
});

/** @hime5 msch.test.publish-flow.leaves-other-lock */
const leavesOtherLock = Effect.gen(function* leaveOtherLock() {
  const start = yield* catalogedBy(TAKES_LEFTPAD);
  const world = yield* pushed(start, "feat(deps): raise tool", leftpadAt({ tool: "3.0.1" }));
  const beside = yield* raisedIn(world);
  const raised = yield* raisedBy(world, { tool: "3.0.1", padding: "2.0.1" });

  expect({ beside, raised }).toStrictEqual({
    beside: [],
    raised: [`${CLI_PACKAGE} 1.0.0 1.0.1`],
  });
});

/** @hime5 msch.test.publish-flow.raises-inner */
const raisesInner = Effect.gen(function* raiseInner() {
  const inner = "@acme/app";
  const world = yield* catalogedBy(`export { pad } from "${inner}";\n`, {
    [`${CLI}/package.json`]: catalogedCli({ devDependencies: { [inner]: "workspace:*" } }),
    [`${APP}/package.json`]: jsonOf({
      name: inner,
      version: "1.0.0",
      private: true,
      devDependencies: { leftpad: "catalog:" },
    }),
    [`${APP}/src/index.ts`]: TAKES_LEFTPAD,
  });
  const raised = yield* raisedBy(world, { padding: "2.0.1" });

  expect(raised).toStrictEqual([`${CLI_PACKAGE} 1.0.0 1.0.1`]);
});

/** @hime5 msch.test.publish-flow.raises-configured */
const raisesConfigured = Effect.gen(function* raiseConfigured() {
  const world = yield* catalogedBy("export const cli = 1;\n", {
    [`${CLI}/vite.config.ts`]: BUNDLING,
  });
  const raised = yield* raisedBy(world, { padding: "2.0.1" });

  expect(raised).toStrictEqual([`${CLI_PACKAGE} 1.0.0 1.0.1`]);
});

const crateAt = (directory: string, name: string): Files => ({
  [`${directory}/Cargo.toml`]: `[package]\nname = "${name}"\nversion = "0.1.0"\n`,
  [`${directory}/src/lib.rs`]: "pub const COUNT: u32 = 1;\n",
});

const tableOf = (crate: Readonly<Record<string, unknown>>): string =>
  Arr.join(
    [
      "[[package]]",
      ...pipe(
        Rec.toEntries(crate),
        Arr.map(([key, value]) => `${key} = ${jsonOf(value)}`),
      ),
    ],
    "\n",
  );

/** @hime5 msch.test.publish-flow.crates-io */
const CRATES_IO = "registry+https://github.com/rust-lang/crates.io-index";

const lockAt = (leftpad: string, rightpad: string): Files => ({
  "Cargo.lock": Arr.join(
    [
      "version = 4",
      tableOf({ name: "core", version: "0.1.0" }),
      tableOf({ name: "kit", version: "0.1.0", dependencies: ["core", "middle"] }),
      tableOf({ name: "leftpad", version: leftpad, source: CRATES_IO }),
      tableOf({ name: "middle", version: "1.0.0", source: CRATES_IO, dependencies: ["leftpad"] }),
      tableOf({ name: "probe", version: "0.1.0", dependencies: ["rightpad"] }),
      tableOf({ name: "rightpad", version: rightpad, source: CRATES_IO }),
    ],
    "\n\n",
  ),
});

const lockedBy = Effect.fn(function* lockedBy(kit: Files) {
  const world = yield* released;
  const { head } = yield* pushed(world, "chore: start again", {
    ...kit,
    ...crateAt(`${KIT}/native/cli`, "kit"),
    ...crateAt(`${APP}/native/core`, "core"),
    ...crateAt(`${APP}/native/probe`, "probe"),
    ...lockAt("1.0.0", "1.0.0"),
  });
  return releasedAt(world, head, [KIT_PACKAGE, NATIVE_PACKAGE, CLI_PACKAGE]);
});

/** @hime5 msch.test.publish-flow.raises-locked */
const raisesLocked = Effect.gen(function* raiseLocked() {
  const world = yield* lockedBy(nativeKitAt("1.0.0"));
  const nothing = yield* raisedIn(world);
  const updated = yield* pushed(world, "fix(deps): raise leftpad", lockAt("1.0.1", "1.0.0"));
  const raised = yield* raisedIn(updated);

  expect({ nothing, raised }).toStrictEqual({
    nothing: [],
    raised: [`${KIT_PACKAGE} 1.0.0 1.0.1`],
  });
});

/** @hime5 msch.test.publish-flow.raises-joined */
const raisesJoined = Effect.gen(function* raiseJoined() {
  const world = yield* lockedBy(nativeKitAt("1.0.0"));
  const fixed = yield* pushed(world, "fix(app): count right", {
    [`${APP}/native/core/src/lib.rs`]: "pub const COUNT: u32 = 2;\n",
  });
  const raised = yield* raisedIn(fixed);

  expect(raised).toStrictEqual([`${KIT_PACKAGE} 1.0.0 1.0.1`]);
});

/** @hime5 msch.test.publish-flow.leaves-other-crates */
const leavesOtherCrates = Effect.gen(function* leaveOtherCrates() {
  const world = yield* lockedBy(nativeKitAt("1.0.0"));
  const updated = yield* pushed(world, "fix(deps): raise rightpad", lockAt("1.0.0", "1.0.1"));
  const raised = yield* raisedIn(updated);

  expect(raised).toStrictEqual([]);
});

/** @hime5 msch.test.publish-flow.leaves-sources */
const leavesSources = Effect.gen(function* leaveSources() {
  const world = yield* lockedBy(kitAt("1.0.0"));
  const updated = yield* pushed(world, "fix(deps): raise leftpad", lockAt("1.0.1", "1.0.0"));
  const raised = yield* raisedIn(updated);

  expect(raised).toStrictEqual([]);
});

/** @hime5 msch.test.publish-flow.services */
const services = Layer.provideMerge(nodeRepositoryFiles, nodeServicesLayer);

layer(services)("the assets of a release", (it) => {
  it.effect("uploads the assets that an earlier upload left out", () => finishesUploads);

  it.effect(
    "uploads no assets that were built from another commit than the tag names",
    () => refusesOtherAssets,
  );

  it.effect("builds the assets of a tag from the commit it names", () => buildsWhatIsTagged);

  it.effect(
    "builds nothing that the workspace got only after the commit of its tag",
    () => buildsWhatTheTagDeclares,
  );

  it.effect(
    "builds the assets of a version on npm from the commit npm names",
    () => buildsWhatNpmHas,
  );
});

layer(services)("the versions of the next release", (it) => {
  it.effect(
    "raises a waiting version that a later change outgrew, and holds it until then",
    () => raisesOutgrown,
  );

  it.effect("raises a version that is behind npm even without a change", () => raisesBehind);

  it.effect(
    "raises packages that another repository published, also in a shallow clone",
    () => raisesSplitOff,
  );

  it.effect(
    "counts exactly the changes since a release that lies deeper than a shallow clone reaches at first",
    () => raisesFarBack("main"),
  );

  it.effect(
    "counts exactly the changes of a merged branch that is longer than a shallow clone reaches at first",
    () => raisesFarBack("long"),
  );

  it.effect(
    "raises a package whose bundle takes in a changed public package",
    () => raisesBundling,
  );

  it.effect(
    "raises a package whose bundle takes in a public package through another one",
    () => raisesThrough,
  );

  it.effect(
    "leaves a package alone when only the version and the documents of a bundled package change",
    () => leavesVersion,
  );

  it.effect(
    "leaves a package alone that only its tests join to a changed public package",
    () => leavesTesting,
  );
});

layer(services)("the changed files that the next release counts", (it) => {
  it.effect("raises a package whose shipped file only moved to its tests", () =>
    raisesKitFor(Rec.keys(FIX), MOVED_FIX),
  );

  it.effect("raises a package of which only a file with a Japanese name changed", () =>
    raisesKitFor(["LICENSE"], JAPANESE),
  );
});

layer(services)("the npm packages in the bundle of the next release", (it) => {
  it.effect("raises a package whose bundle takes in an updated package of the catalog", () =>
    raisesCliFor({ leftpad: "1.0.1" }),
  );

  it.effect(
    "raises a package whose bundle takes in an updated package that the catalog gives another name",
    () => raisesAliased,
  );

  it.effect("raises a package whose bundle takes in an update that only pnpm-lock.yaml names", () =>
    raisesCliFor({ padding: "2.0.1" }),
  );

  it.effect("raises a package whose bundle takes in a package with another patch", () =>
    raisesCliFor({ patch: "(patch_hash=second)" }),
  );

  it.effect(
    "raises a package whose bundle takes in a workspace with the updated package",
    () => raisesInner,
  );

  it.effect(
    "raises a package whose vite.config.ts puts the updated package into its bundle",
    () => raisesConfigured,
  );

  it.effect(
    "leaves a package alone that leaves the updated package of the catalog to its users",
    () => leavesPeer,
  );

  it.effect(
    "leaves a package alone that only its tests join to an updated package of the catalog",
    () => leavesTool,
  );

  it.effect(
    "leaves out the updates of pnpm-lock.yaml that the bundle does not take in",
    () => leavesOtherLock,
  );
});

layer(services)("the native binary of the next release", (it) => {
  it.effect("raises a package that compiles an updated crate of Cargo.lock", () => raisesLocked);

  it.effect(
    "raises a package that compiles a changed crate of another workspace",
    () => raisesJoined,
  );

  it.effect(
    "leaves a package alone that does not compile the updated crate",
    () => leavesOtherCrates,
  );

  it.effect("leaves a package alone that ships its crate as sources", () => leavesSources);
});

layer(services)("the start of a release", (it) => {
  it.effect("publishes only from a commit whose verify passed", () => startsVerified);

  it.effect(
    "starts a workspace unless the newest run on the commit still goes or did not succeed",
    () => startsAfterOlder,
  );

  it.effect(
    "publishes only from the sources of the native packages that are out",
    () => followsNatives,
  );

  it.effect(
    "holds the dependents of a version whose provenance npm does not show yet",
    () => waitsForProvenance,
  );

  it.effect("waits without failing while a dependency is not out", () => waitsForDependency);

  it.effect(
    "does not start a workspace again whose run on the commit did not succeed",
    () => startsOnce,
  );
});

layer(services)("the tag of a release", (it) => {
  it.effect("tags the commit npm names, and fails while npm cannot name it", () => tagsProvenance);

  it.effect("tags an older version without a tag once npm names its commit", () => tagsOlder);

  it.effect(
    "leaves versions without a tag that this repository did not publish",
    () => leavesForeign,
  );

  it.effect("tags a private workspace at the commit that sets its version", () => tagsPrivate);
});

layer(services)("the native packages of a release", (it) => {
  it.effect("finishes a version of which one native package is out", () => finishesNatives);

  it.effect(
    "publishes nothing next to a native package that was built from other sources",
    () => refusesOtherNatives,
  );
});
