import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { idleVerifyEntries } from "./idle-verify.ts";

/** @hime5 msch.test.idle-verify.run */
const RUN = {
  tasks: {
    verify: { command: [], dependsOn: ["@acme/kit#verify", "@acme/app#verify", "attw"] },
    attw: { command: "vpa-attw", dependsOn: ["@acme/kit#build", "@acme/app#build"] },
    other: { command: [], dependsOn: ["@acme/kit#size"] },
  },
};

const configOf = (verify: string): string =>
  `export default {\n  run: {\n    tasks: {\n      verify: ${verify},\n    },\n  },\n};\n`;

/** @hime5 msch.test.idle-verify.finds-idle */
const findsIdle = Effect.gen(function* findsIdle() {
  const files = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({
    "package.json": '{ "name": "acme", "private": true }\n',
    "pnpm-workspace.yaml": "packages:\n  - libs/*\n",
    "libs/app/package.json": '{ "name": "@acme/app" }\n',
    "libs/app/vite.config.ts": configOf('{ command: "check-it", dependsOn: ["build"] }'),
    "libs/kit/package.json": '{ "name": "@acme/kit" }\n',
    "libs/kit/vite.config.ts": configOf(
      '{\n        command: [],\n        dependsOn: [\n          "build",\n          "size",\n          "@acme/app#build",\n          { task: "build", from: "dependencies" },\n        ],\n      }',
    ),
  });
  const problems = yield* idleVerifyEntries(root, { run: RUN });

  expect(
    pipe(
      problems,
      Arr.map(({ rule, file, line }) => `${rule} ${files.relative(root, file)}:${String(line)}`),
    ),
  ).toStrictEqual([
    "idle-verify libs/kit/vite.config.ts:7",
    "idle-verify libs/kit/vite.config.ts:9",
  ]);
});

layer(fixtureLayer)("idleVerifyEntries", (it) => {
  it.effect(
    "finds what the root verify already waits for, unless the verify task runs a command after it",
    () => findsIdle,
  );
});
