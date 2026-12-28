import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect, FileSystem, Layer, Option, Schema } from "effect";
import { ChildProcess } from "effect/process";
import { expect } from "vite-plus/test";

import { cacheReportOf } from "./verify-cache.ts";

/** @hime5 msch.test.verify-cache-boundary.timeout */
const TIMEOUT = 120_000;

/** @hime5 msch.test.verify-cache-boundary.package-json */
const PACKAGE_JSON = '{"name":"verify-cache-fixture","private":true,"type":"module"}\n';

/** @hime5 msch.test.verify-cache-boundary.cached-task */
const CACHED = "cached";

/** @hime5 msch.test.verify-cache-boundary.plain-task */
const PLAIN = "plain";

/** @hime5 msch.test.verify-cache-boundary.input */
const INPUT = "src/input.txt";

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

const configText = Effect.fn(function* configText() {
  const json = yield* encodeJson({
    run: {
      tasks: {
        [CACHED]: {
          command: "node -e 0",
          cache: { input: [INPUT], output: [], untrackedEnv: [] },
        },
        [PLAIN]: { command: "node -e 0", cache: false },
      },
    },
  });
  return `export default ${json};\n`;
});

const reportOn = (root: string, task: string): ReturnType<typeof cacheReportOf> =>
  cacheReportOf({ args: [task], env: {}, cwd: Option.some(root) });

const ran = Effect.fn(function* ran(root: string, task: string) {
  const handle = yield* ChildProcess.make("vp", ["run", task], {
    cwd: root,
    extendEnv: true,
    stdin: "ignore",
    stdout: "ignore",
    stderr: "ignore",
  });
  yield* handle.exitCode;
}, Effect.scoped);

const reportsOver = Effect.fn(function* reportsOver() {
  const fs = yield* FileSystem.FileSystem;
  const root = yield* gitRepositoryWith({
    "package.json": PACKAGE_JSON,
    "vite.config.ts": yield* configText(),
    [INPUT]: "one\n",
  });
  const first = yield* reportOn(root, CACHED);
  yield* ran(root, CACHED);
  const second = yield* reportOn(root, CACHED);
  yield* fs.writeFileString(`${root}/${INPUT}`, "two\n");
  const third = yield* reportOn(root, CACHED);
  const uncached = yield* reportOn(root, PLAIN);
  return { first, second, third, uncached };
});

const reasonOf = (report: Effect.Success<ReturnType<typeof cacheReportOf>>): string => {
  if (report.kind === "not-hit") {
    return report.reason;
  }
  return "";
};

const reportsFollowTheCache = Effect.fn(function* reportsFollowTheCache() {
  const { first, second, third, uncached } = yield* reportsOver();

  expect(first).toMatchObject({ kind: "not-hit", status: "noBaseline" });
  expect(second).toStrictEqual({ kind: "hit" });
  expect(third).toMatchObject({ kind: "not-hit", status: "changed" });
  expect(reasonOf(third)).toContain(INPUT);
  expect(uncached).toMatchObject({ kind: "not-hit", status: "disabled" });
});

layer(Layer.merge(fixtureLayer, nodeServicesLayer))("verify cache report boundary", (it) => {
  it.effect(
    "reports the cache status and the changed input of a real vp dry run",
    () => reportsFollowTheCache(),
    TIMEOUT,
  );
});
