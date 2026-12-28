import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  FixtureFiles,
  fixtureLayer,
  gitRepositoryWith,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Number as Num, Option, Ref, Sink, Stream, pipe } from "effect";
import { ChildProcessSpawner } from "effect/process";
import { expect } from "vite-plus/test";

import { sourceIn } from "./cached-source.ts";

/** @hime5 msch.test.cached-source.manifest */
const MANIFEST = "Cargo.toml";

/** @hime5 msch.test.cached-source.crate-parents */
const CRATE_PARENTS = ["crates", "node_modules"] as const;

/** @hime5 msch.test.cached-source.workspace */
const WORKSPACE: Readonly<Record<string, string>> = {
  ".gitignore": "node_modules\n",
  "Cargo.lock": "version = 4\n",
  "Cargo.toml": 'workspace.members = ["crates/*"]\n',
  "crates/alpha/Cargo.toml": "name = 'alpha'",
  "node_modules/native/Cargo.toml": "name = 'native'",
};

/** @hime5 msch.test.cached-source.encoder */
const ENCODER = new TextEncoder();

/** @hime5 msch.test.cached-source.fake-pid */
const FAKE_PID = 1;

/** @hime5 msch.test.cached-source.success */
const SUCCESS = 0;

/** @hime5 msch.test.cached-source.no-runs */
const NO_RUNS = 0;

/** @hime5 msch.test.cached-source.first-run */
const FIRST_RUN = 1;

/** @hime5 msch.test.cached-source.edit */
type Edit = (root: string) => Effect.Effect<void, never, FixtureFiles | RepositoryFiles>;

/** @hime5 msch.test.cached-source.scenario */
interface Scenario {
  readonly title: string;
  readonly whileCargoRuns: Edit;
  readonly afterwards: Edit;
}

const nothing: Edit = () => Effect.void;

const write =
  (name: string, text: string): Edit =>
  (root) =>
    Effect.gen(function* writeInto() {
      const files = yield* RepositoryFiles;
      const fixtures = yield* FixtureFiles;
      yield* fixtures.writeFile(files.join(root, name), text);
    });

const remove =
  (name: string): Edit =>
  (root) =>
    Effect.gen(function* removeFrom() {
      const files = yield* RepositoryFiles;
      yield* files.removeFile(files.join(root, name));
    });

const both =
  (first: Edit, second: Edit): Edit =>
  (root) =>
    Effect.andThen(first(root), second(root));

/** @hime5 msch.test.cached-source.scenarios */
const SCENARIOS: readonly Scenario[] = [
  {
    title: "a crate directory is renamed",
    whileCargoRuns: nothing,
    afterwards: both(
      remove("crates/alpha/Cargo.toml"),
      write("crates/beta/Cargo.toml", "name = 'alpha'"),
    ),
  },
  {
    title: "a crate is added that Git does not know yet",
    whileCargoRuns: nothing,
    afterwards: write("crates/gamma/Cargo.toml", "name = 'gamma'"),
  },
  {
    title: "the manifest of a crate changes",
    whileCargoRuns: nothing,
    afterwards: write("crates/alpha/Cargo.toml", "name = 'alpha', features = ['gpu']"),
  },
  {
    title: "the manifest of a crate that Git ignores changes",
    whileCargoRuns: nothing,
    afterwards: write("node_modules/native/Cargo.toml", "name = 'native', features = ['gpu']"),
  },
  {
    title: "the manifest of a crate changes while cargo reads it",
    whileCargoRuns: write("crates/alpha/Cargo.toml", "name = 'alpha', features = ['gpu']"),
    afterwards: nothing,
  },
];

const manifestsIn = Effect.fn(function* manifestsIn(root: string) {
  const files = yield* RepositoryFiles;
  const names = yield* Effect.forEach(
    CRATE_PARENTS,
    (parent) =>
      files
        .readDirectory(files.join(root, parent))
        .pipe(Effect.map(Arr.map((name) => files.join(root, parent, name, MANIFEST)))),
    { concurrency: 1 },
  );
  const texts = yield* Effect.forEach(
    Arr.flatten(names),
    (manifest) =>
      files.readFile(manifest).pipe(Effect.map(Option.map((text) => ({ manifest, text })))),
    { concurrency: 1 },
  );
  return Arr.getSomes(texts);
});

type Manifest = Readonly<Effect.Success<ReturnType<typeof manifestsIn>>[number]>;

const metadataOf = (root: string, manifests: readonly Manifest[]): string => {
  const packages = pipe(
    manifests,
    Arr.map(
      ({ manifest, text }) =>
        `{"id":"${manifest}","name":"${text}","manifest_path":"${manifest}","source":null}`,
    ),
    Arr.join(","),
  );
  return `{"packages":[${packages}],"resolve":{"nodes":[]},"workspace_members":[],"workspace_root":"${root}"}`;
};

const handleOf = (stdout: string): ChildProcessSpawner.ChildProcessHandle => {
  const exitCode = ChildProcessSpawner.ExitCode(SUCCESS);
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

const cargoIn = Effect.fn(function* cargoIn(root: string, runs: Ref.Ref<number>, meanwhile: Edit) {
  const services = yield* Effect.context<FixtureFiles | RepositoryFiles>();
  const answer = Effect.fn(function* answer() {
    const manifests = yield* manifestsIn(root);
    const run = yield* Ref.updateAndGet(runs, Num.increment);
    if (run === FIRST_RUN) {
      yield* meanwhile(root);
    }
    return handleOf(metadataOf(root, manifests));
  });
  return ChildProcessSpawner.make(() => Effect.provide(answer(), services));
});

const loadedTwice = Effect.fn(function* loadedTwice({
  whileCargoRuns,
  afterwards,
}: Omit<Scenario, "title">) {
  const root = yield* gitRepositoryWith(WORKSPACE);
  const runs = yield* Ref.make(NO_RUNS);
  const cargo = yield* cargoIn(root, runs, whileCargoRuns);
  const load = sourceIn(root).pipe(
    Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, cargo),
  );
  yield* load;
  yield* afterwards(root);
  const { metadata } = yield* load;
  const present = yield* manifestsIn(root);
  return {
    loaded: pipe(
      metadata.packages,
      Arr.map((entry): Manifest => ({ manifest: entry.manifest_path, text: entry.name })),
    ),
    present,
    runs: yield* Ref.get(runs),
  };
});

const loadsWhatIsThere = Effect.fn(function* loadsWhatIsThere(scenario: Scenario) {
  const { loaded, present } = yield* loadedTwice(scenario);

  expect(loaded).toStrictEqual(present);
});

/** @hime5 msch.test.cached-source.asks-once */
const asksOnce = Effect.gen(function* asksOnce() {
  const { loaded, present, runs } = yield* loadedTwice({
    whileCargoRuns: nothing,
    afterwards: nothing,
  });

  expect(loaded).toStrictEqual(present);
  expect(runs).toBe(FIRST_RUN);
});

layer(fixtureLayer)("the cached cargo metadata", (it) => {
  it.effect.each(SCENARIOS)("names the crates that are there after $title", loadsWhatIsThere);

  it.effect("is read from cargo once while no manifest changes", () => asksOnce);
});
