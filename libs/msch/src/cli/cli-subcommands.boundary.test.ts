import { layer } from "@effect/vitest";
import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect, FileSystem, Layer, Path, Stream, String as Str } from "effect";
import { ChildProcess } from "effect/process";
import { expect } from "vite-plus/test";

import manifest from "#package.json" with { type: "json" };

/** @hime5 msch.test.cli-subcommands.passed */
const PASSED = 0;

/** @hime5 msch.test.cli-subcommands.failed */
const FAILED = 1;

/** @hime5 msch.test.cli-subcommands.overlong-count */
const OVERLONG_COUNT = 101;

/** @hime5 msch.test.cli-subcommands.timeout */
const CLI_TIMEOUT = 120_000;

/** @hime5 msch.test.cli-subcommands.verify-workflow */
const VERIFY_WORKFLOW = `name: verify
on: push
jobs:
  verify:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: vp run verify
`;

const textOf = <Err, Req>(
  stream: Stream.Stream<Uint8Array, Err, Req>,
): Effect.Effect<string, Err, Req> => stream.pipe(Stream.decodeText(), Stream.mkString);

const mschIn = Effect.fn(function* mschIn(root: string, args: readonly string[]) {
  const path = yield* Path.Path;
  const cli = path.join(import.meta.dirname, "..", "..", "bin", "msch.ts");
  const handle = yield* ChildProcess.make(process.execPath, [cli, ...args], {
    cwd: root,
    extendEnv: true,
  });
  const [stdout, stderr, status] = yield* Effect.all(
    [textOf(handle.stdout), textOf(handle.stderr), handle.exitCode],
    { concurrency: "unbounded" },
  );
  return { stdout, stderr, status: Number(status) };
});

/** @hime5 msch.test.cli-subcommands.linked-commit-repo */
const linkedCommitRepo = Effect.gen(function* linkedCommitRepo() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* gitRepositoryWith({
    ".gitignore": "node_modules\n",
    "package.json": '{ "name": "fixture", "private": true, "type": "module" }\n',
    "vite.config.ts": `import { defineConfig } from "${manifest.name}";\nexport default defineConfig();\n`,
  });
  const target = path.join(root, "node_modules", manifest.name);
  yield* fs.makeDirectory(path.dirname(target), { recursive: true });
  yield* fs.symlink(path.resolve(import.meta.dirname, "..", ".."), target);
  return root;
});

const writeMessage = Effect.fn(function* writeMessage(root: string, name: string, text: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const file = path.join(root, name);
  yield* fs.writeFileString(file, text);
  return file;
});

/** @hime5 msch.test.cli-subcommands.validates-commit-messages */
const validatesCommitMessages = Effect.gen(function* validatesCommitMessages() {
  const root = yield* linkedCommitRepo;
  const valid = yield* writeMessage(root, "valid.txt", "feat(msch): 境界を絞る\n");
  const invalidHeader = yield* writeMessage(root, "invalid-header.txt", "bad message\n");
  const overlong = yield* writeMessage(
    root,
    "overlong.txt",
    `feat(msch): ${Str.repeat(OVERLONG_COUNT)("a")}\n`,
  );
  const statuses = yield* Effect.forEach(
    [valid, invalidHeader, overlong],
    (file) => mschIn(root, ["--commit-msg", file]).pipe(Effect.map(({ status }) => status)),
    { concurrency: 1 },
  );

  expect(statuses).toStrictEqual([PASSED, FAILED, FAILED]);
});

const workflowExists = Effect.fn(function* workflowExists(root: string, name: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  return yield* fs.exists(path.join(root, ".github/workflows", name));
});

const syncsCi = Effect.fn(function* syncsCi(directory: string) {
  const path = yield* Path.Path;
  const root = yield* gitRepositoryWith({
    "package.json": '{ "name": "fixture", "private": true }\n',
    "pnpm-workspace.yaml": `packages: []\ncatalog:\n  "${manifest.name}": ${manifest.version}\n`,
    ".github/workflows/verify.yml": VERIFY_WORKFLOW,
    "docs/guide/index.txt": "guide\n",
  });
  const statuses = yield* Effect.forEach(
    [["ci"], ["ci"]],
    (args) => mschIn(path.join(root, directory), args).pipe(Effect.map(({ status }) => status)),
    { concurrency: 1 },
  );
  const hasCache = yield* workflowExists(root, "cache.yml");
  const hasVerifyRenovate = yield* workflowExists(root, "verify-renovate.yml");

  expect(statuses).toStrictEqual([PASSED, PASSED]);
  expect({ hasCache, hasVerifyRenovate }).toStrictEqual({
    hasCache: true,
    hasVerifyRenovate: true,
  });
});

layer(Layer.merge(fixtureLayer, nodeServicesLayer))("msch CLI subcommands", (it) => {
  it.effect(
    "validates --commit-msg for valid headers, invalid headers, and overlong lines",
    () => validatesCommitMessages,
    CLI_TIMEOUT,
  );

  it.effect("syncs CI workflows idempotently on ci", () => syncsCi("."), CLI_TIMEOUT);

  it.effect(
    "works on the repository when it starts in a directory below the root",
    () => syncsCi("docs/guide"),
    CLI_TIMEOUT,
  );
});
