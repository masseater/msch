import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { emptyWaits } from "./empty-wait.ts";

const waitingFor = (entry: string): string =>
  `export default defineConfig({\n  run: {\n    tasks: {\n      test: {\n        command: "x",\n        dependsOn: [${entry}],\n      },\n    },\n  },\n});\n`;

const findingsFor = Effect.fn(function* findingsFor(entry: string) {
  const files = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({
    "package.json": '{ "name": "acme", "private": true }\n',
    "pnpm-workspace.yaml": "packages:\n  - libs/*\n",
    "libs/app/package.json": `{
      "name": "@acme/app",
      "dependencies": { "@acme/kit": "workspace:*", "@acme/spread": "1.0.0" },
      "devDependencies": { "@acme/spread": "workspace:*" },
      "optionalDependencies": { "@acme/gone": "workspace:*" }
    }\n`,
    "libs/app/vite.config.ts": waitingFor(entry),
    "libs/kit/package.json": '{ "name": "@acme/kit", "scripts": { "generate": "x" } }\n',
    "libs/kit/vite.config.ts": waitingFor('"build"'),
    "libs/spread/package.json": '{ "name": "@acme/spread" }\n',
    "libs/spread/vite.config.ts":
      "export default defineConfig({ run: { tasks: { ...(await addonTasks()) } } });\n",
  });
  const problems = yield* emptyWaits(root);
  return pipe(
    problems,
    Arr.map(({ rule, file, line }) => `${rule} ${files.relative(root, file)}:${String(line)}`),
  );
});

/** @hime5 msch.test.empty-wait.found */
const FOUND = ["empty-wait libs/app/vite.config.ts:6"];

layer(fixtureLayer)("emptyWaits", (it) => {
  it.effect.each([
    '{ task: "native", from: "dependencies" }',
    '{ task: "test", from: ["peerDependencies"] }',
    "{ task: `native`, from: DEPENDENCY_SECTION.dependencies }",
    '...addonTest().dependsOn, { task: "native", from: ["dependencies", "peerDependencies"] }',
  ])("finds %s, which no workspace of the section answers", (entry) =>
    Effect.gen(function* findsEmptyWait() {
      const found = yield* findingsFor(entry);

      expect(found).toStrictEqual(FOUND);
    }),
  );

  it.effect.each([
    '"native"',
    '{ task: "test", from: "dependencies" }',
    '{ task: "generate", from: "dependencies" }',
    '{ task: "native", from: ["dependencies", DEPENDENCY_SECTION.devDependencies] }',
    '{ task: "native", from: "optionalDependencies" }',
    '{ task: "native", from: SECTIONS }',
    "...addonTest().dependsOn",
  ])("accepts %s, which a workspace answers or the source does not decide", (entry) =>
    Effect.gen(function* acceptsWait() {
      const found = yield* findingsFor(entry);

      expect(found).toStrictEqual([]);
    }),
  );
});
