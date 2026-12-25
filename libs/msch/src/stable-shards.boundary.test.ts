import { layer } from "@effect/vitest";
import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  FixtureFiles,
  directoryWith,
  fixtureLayer,
} from "@r_masseater/repo-kit/repository-fixtures";
import {
  Array as Arr,
  Effect,
  Layer,
  Option,
  Order,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { expect } from "vite-plus/test";

/** @hime5 msch.test.stable-shards-run.timeout */
const TIMEOUT = 60_000;

/** @hime5 msch.test.stable-shards-run.passed */
const PASSED = 0;

/** @hime5 msch.test.stable-shards-run.every-directory */
const EVERY_DIRECTORY = ["libs/a", "libs/b"];

/** @hime5 msch.test.stable-shards-run.names */
const NAMES = ["a/first", "a/second", "a/third", "b/first", "b/second", "b/third"];

/** @hime5 msch.test.stable-shards-run.sources */
const SOURCES = Rec.fromIterableWith(NAMES, (name): readonly [string, string] => [
  `libs/${name}.test.ts`,
  `import { appendFileSync } from "node:fs";
import { expect, test } from "vite-plus/test";

test("records its name", () => {
  appendFileSync("runs.txt", "${name}\\n");

  expect("${name}").toBeTruthy();
});
`,
]);

/** @hime5 msch.test.stable-shards-run.repository */
const repository = Effect.gen(function* repository() {
  const fixtures = yield* FixtureFiles;
  const files = yield* RepositoryFiles;
  const split = files.join(import.meta.dirname, "stable-shards.ts");
  const root = yield* directoryWith({
    ...SOURCES,
    "package.json": '{"name":"shards","private":true,"type":"module"}',
    "vite.config.ts": `import { StableShards } from "${split}";

export default { test: { passWithNoTests: true, sequence: { sequencer: StableShards } } };
`,
  });
  const installed = files.join(import.meta.dirname, "..", "node_modules", "vite-plus");
  yield* fixtures.symlink(installed, files.join(root, "node_modules", "vite-plus"));
  return root;
});

const inLibraryB = (names: readonly string[]): readonly string[] =>
  pipe(names, Arr.filter(Str.startsWith("b/")));

const namesRun = Effect.fn(function* namesRun(
  root: string,
  shard: string,
  directories: readonly string[],
) {
  const files = yield* RepositoryFiles;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const runs = files.join(root, "runs.txt");
  yield* files.writeFile(runs, "");
  const code = yield* spawner.exitCode(
    ChildProcess.make("vp", ["test", "run", `--shard=${shard}`, ...directories], {
      cwd: root,
      extendEnv: true,
      stdin: "ignore",
      stdout: "ignore",
      stderr: "inherit",
    }),
  );
  const text = yield* files.readFile(runs);

  expect(Number(code)).toBe(PASSED);

  const names = pipe(
    Option.toArray(text),
    Arr.flatMap((found) => Str.split(found, "\n")),
    Arr.filter(Str.isNonEmpty),
  );
  return Arr.sort(names, Order.String);
});

/** @hime5 msch.test.stable-shards-run.keeps-each-file-in-its-shard */
const keepsEachFileInItsShard = Effect.gen(function* keepsEachFileInItsShard() {
  const root = yield* repository;
  const first = yield* namesRun(root, "1/2", EVERY_DIRECTORY);
  const second = yield* namesRun(root, "2/2", EVERY_DIRECTORY);
  const firstOfOne = yield* namesRun(root, "1/2", ["libs/b"]);
  const secondOfOne = yield* namesRun(root, "2/2", ["libs/b"]);
  const together = Arr.sort([...first, ...second], Order.String);

  expect(together).toStrictEqual(NAMES);
  expect(firstOfOne).toStrictEqual(inLibraryB(first));
  expect(secondOfOne).toStrictEqual(inLibraryB(second));
}).pipe(Effect.scoped);

layer(Layer.mergeAll(fixtureLayer, nodeServicesLayer))("a sharded test run", (it) => {
  it.effect(
    "keeps each file in its shard when fewer files are selected",
    () => keepsEachFileInItsShard,
    TIMEOUT,
  );
});
