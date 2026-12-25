import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { FixtureFiles, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, FileSystem, Layer, String as Str, pipe } from "effect";
import { ChildProcess } from "effect/process";
import { expect } from "vite-plus/test";

import { dailyCommandOf } from "./daily-command.ts";

/** @hime5 msch.test.daily-command.executable-mode */
const EXECUTABLE_MODE = 0o755;

/** @hime5 msch.test.daily-command.passed */
const PASSED = 0;

/** @hime5 msch.test.daily-command.log */
const LOG = "calls.log";

/** @hime5 msch.test.daily-command.lookups */
const LOOKUPS = ["exits", "published", "upstream", "refs"];

/** @hime5 msch.test.daily-command.workflow-lint */
const WORKFLOW_LINT = "fu4";

/** @hime5 msch.test.daily-command.msch */
const MSCH = `#!/bin/sh
echo "$1" >> ${LOG}
[ "$1" != "$BROKEN" ]
`;

/** @hime5 msch.test.daily-command.node */
const NODE = `#!/bin/sh
echo ${WORKFLOW_LINT} >> ${LOG}
[ ${WORKFLOW_LINT} != "$BROKEN" ]
`;

const programsIn = Effect.fn(function* programsIn(directory: string) {
  const fs = yield* FileSystem.FileSystem;
  const fixtures = yield* FixtureFiles;
  yield* fixtures.writeFile(`${directory}/msch`, MSCH);
  yield* fixtures.writeFile(`${directory}/node`, NODE);
  yield* fs.chmod(`${directory}/msch`, EXECUTABLE_MODE);
  yield* fs.chmod(`${directory}/node`, EXECUTABLE_MODE);
});

const ranWith = Effect.fn(function* ranWith(workflows: boolean, broken: string) {
  const fs = yield* FileSystem.FileSystem;
  const fixtures = yield* FixtureFiles;
  const directory = yield* fixtures.makeTempDirectory;
  yield* programsIn(directory);
  const handle = yield* ChildProcess.make("/bin/sh", ["-c", dailyCommandOf(workflows)], {
    cwd: directory,
    env: { PATH: directory, BROKEN: broken },
    extendEnv: false,
    stdin: "ignore",
  });
  const code = yield* handle.exitCode;
  const log = yield* fs.readFileString(`${directory}/${LOG}`);
  const calls = pipe(Str.split(log, "\n"), Arr.filter(Str.isNonEmpty));
  return { calls, failed: code !== PASSED };
}, Effect.scoped);

/** @hime5 msch.test.daily-command.fails-with-any-part */
const failsWithAnyPart = Effect.gen(function* failsWithAnyPart() {
  const all = [...LOOKUPS, WORKFLOW_LINT];
  const passing = yield* ranWith(true, "nothing");
  const failing = yield* Effect.forEach(all, (part) => ranWith(true, part), { concurrency: 1 });
  const withoutWorkflows = yield* Effect.forEach(LOOKUPS, (part) => ranWith(false, part), {
    concurrency: 1,
  });

  expect(passing).toStrictEqual({ calls: all, failed: false });
  expect(failing).toStrictEqual(
    pipe(
      all,
      Arr.map(() => ({ calls: all, failed: true })),
    ),
  );
  expect(withoutWorkflows).toStrictEqual(
    pipe(
      LOOKUPS,
      Arr.map(() => ({ calls: LOOKUPS, failed: true })),
    ),
  );
});

layer(Layer.mergeAll(fixtureLayer, nodeServicesLayer))("daily command", (it) => {
  it.effect("runs every part and fails when one of them found something", () => failsWithAnyPart);
});
