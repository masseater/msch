import { layer as platformLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { checkHistory } from "@r_masseater/msch-checks/history-checks";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  FixtureFiles,
  changedRepositoryWith,
  fixtureLayer,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, ConfigProvider, Effect, Layer, Order, pipe } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { expect } from "vite-plus/test";

import { checkWorkTree } from "./check-work-tree.ts";

/** @hime5 msch.test.history-checks.timeout */
const TIMEOUT = 120_000;

/** @hime5 msch.test.history-checks.subcommand */
const SUBCOMMAND = 1;

const migration = (name: string): Readonly<Record<string, string>> => ({
  [`libs/kit/drizzle/${name}/snapshot.json`]: "{}\n",
  [`libs/kit/drizzle/${name}/migration.sql`]: "SELECT 1;\n",
});

const manifest = (version: string): string =>
  `{\n  "name": "@example-org/kit",\n  "version": "${version}"\n}\n`;

const workspaceFile = (version: string): string =>
  `packages:\n  - libs/*\ncatalog:\n  is-odd: ${version}\n`;

/** @hime5 msch.test.history-checks.repository */
const repository = Effect.gen(function* repository() {
  const fixtures = yield* FixtureFiles;
  const root = yield* changedRepositoryWith(
    {
      "package.json": '{ "name": "fixture", "private": true, "type": "module" }\n',
      "pnpm-workspace.yaml": workspaceFile("3.0.1"),
      "libs/kit/package.json": manifest("1.0.0"),
      ...migration("20261003000000_applied"),
    },
    {
      "pnpm-workspace.yaml": workspaceFile("3.0.0"),
      "libs/kit/package.json": manifest("1.1.0"),
      ...migration("20261002000000_late"),
    },
  );
  yield* fixtures.commitAll(root);
  yield* fixtures.commit(root);
  return root;
});

/** @hime5 msch.test.history-checks.registry */
const registry = HttpClient.make((request) =>
  Effect.succeed(HttpClientResponse.fromWeb(request, new Response("", { status: 404 }))),
);

/** @hime5 msch.test.history-checks.check */
type Check = (
  root: string,
) => Effect.Effect<
  Effect.Success<ReturnType<typeof checkHistory>>,
  Effect.Error<ReturnType<typeof checkHistory> | ReturnType<typeof checkWorkTree>>,
  Effect.Services<ReturnType<typeof checkHistory> | ReturnType<typeof checkWorkTree>>
>;

const recordingHistory = (
  files: RepositoryFiles["Service"],
  root: string,
  asked: (operation: string) => void,
): RepositoryFiles["Service"] => {
  const noting =
    <Rest extends readonly unknown[], Answer>(
      operation: string,
      run: (directory: string, ...rest: Rest) => Answer,
    ) =>
    (directory: string, ...rest: Rest): Answer => {
      asked(operation);
      return run(directory, ...rest);
    };
  return {
    ...files,
    changedFiles: noting("changedFiles", files.changedFiles),
    commitMessages: noting("commitMessages", files.commitMessages),
    committedAt: noting("committedAt", files.committedAt),
    gitOutput: (directory, args): ReturnType<RepositoryFiles["Service"]["gitOutput"]> => {
      if (directory !== root) {
        return Effect.succeedNone;
      }
      asked(Arr.join(["git", ...Arr.take(args, SUBCOMMAND)], " "));
      return files.gitOutput(directory, args);
    },
    history: noting("history", files.history),
    mergeBase: noting("mergeBase", files.mergeBase),
    readAtRevision: noting("readAtRevision", files.readAtRevision),
  };
};

const observed = Effect.fn(function* observed(root: string, check: Check) {
  const files = yield* RepositoryFiles;
  const operations = new Set<string>();
  const recording = recordingHistory(files, root, (operation) => {
    operations.add(operation);
  });
  const problems = yield* check(root).pipe(
    Effect.provideService(RepositoryFiles, recording),
    Effect.provideService(HttpClient.HttpClient, registry),
    Effect.provideService(
      ConfigProvider.ConfigProvider,
      ConfigProvider.fromUnknown({ VPA_BASE: "HEAD~1" }),
    ),
  );
  const rules = pipe(
    problems,
    Arr.map(({ rule }) => rule),
    Arr.dedupe,
  );
  return {
    operations: Arr.sort([...operations], Order.String),
    rules: Arr.sort(rules, Order.String),
  };
});

/** @hime5 msch.test.history-checks.comparing-rules */
const COMPARING_RULES: readonly string[] = [
  "hand-set-version",
  "migration-order",
  "version-downgrade",
];

/** @hime5 msch.test.history-checks.only-history-reads-history */
const onlyHistoryReadsHistory = Effect.gen(function* onlyHistoryReadsHistory() {
  const root = yield* repository;
  const history = yield* observed(root, checkHistory);
  const tree = yield* observed(root, checkWorkTree);

  expect(history).toStrictEqual({
    operations: ["changedFiles", "git log", "mergeBase", "readAtRevision"],
    rules: COMPARING_RULES,
  });
  expect(tree.operations).toStrictEqual(["git cat-file", "git ls-files"]);
  expect(Arr.intersection(tree.rules, COMPARING_RULES)).toStrictEqual([]);
});

layer(Layer.mergeAll(fixtureLayer, platformLayer))("history checks", (it) => {
  it.effect(
    "compare versions and migrations with the base, and the checks of the cached task never do",
    () => onlyHistoryReadsHistory,
    TIMEOUT,
  );
});
