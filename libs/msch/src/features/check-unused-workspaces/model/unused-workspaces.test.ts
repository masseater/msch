import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Layer, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkUnusedWorkspaces } from "./unused-workspaces.ts";

/**
 * Workspace manifest of the fixture, with apps and libraries.
 * @hime5 msch.test.unused-workspaces.workspace
 */
const WORKSPACE = "packages:\n  - apps/*\n  - libs/*\n";

/**
 * Lockfile of the fixture, recording which workspace depends on which.
 * @hime5 msch.test.unused-workspaces.lockfile
 */
const LOCKFILE = `lockfileVersion: '9.0'

settings:
  autoInstallPeers: true
  excludeLinksFromLockfile: false

importers:

  .: {}

  apps/site:
    dependencies:
      used:
        specifier: workspace:*
        version: link:../../libs/used

  apps/worker: {}

  libs/used: {}

  libs/unused: {}

  libs/self:
    devDependencies:
      self:
        specifier: workspace:*
        version: link:.

  libs/published: {}

  libs/command: {}

  libs/tasked: {}

  libs/released: {}
`;

/**
 * Alchemy stack that deploys a worker, which makes its workspace used.
 * @hime5 msch.test.unused-workspaces.stack
 */
const STACK = `import { Stack } from "alchemy";

export default Stack.make("worker", { main: "./src/app/worker.ts" });
`;

/** Writes a private package manifest with the given fields. */
const manifest = (fields: string): string => `{ "private": true, ${fields} }\n`;

/**
 * Fixture repository mixing used and unused libraries and apps.
 * @hime5 msch.test.unused-workspaces.repository
 */
const REPOSITORY: Readonly<Record<string, string>> = {
  "pnpm-workspace.yaml": WORKSPACE,
  "pnpm-lock.yaml": LOCKFILE,
  "package.json": manifest(`"name": "root"`),
  "apps/site/package.json": manifest(`"name": "site"`),
  "apps/site/vite.config.ts": `export default { run: { tasks: { build: { command: "vp build", dependsOn: ["tasked#generate"] } } } };\n`,
  "apps/worker/package.json": manifest(`"name": "worker", "exports": "./src/app/worker.ts"`),
  "apps/worker/alchemy.run.ts": STACK,
  "apps/worker/src/app/worker.ts": "export default {};\n",
  "libs/used/package.json": manifest(`"name": "used", "exports": "./src/index.ts"`),
  "libs/unused/package.json": manifest(`"name": "unused", "exports": "./src/index.ts"`),
  "libs/self/package.json": manifest(`"name": "self", "main": "./src/index.ts"`),
  "libs/published/package.json": `{ "name": "published", "exports": "./src/index.ts" }\n`,
  "libs/command/package.json": manifest(
    `"name": "command", "bin": "./bin/command.ts", "exports": "./src/index.ts"`,
  ),
  "libs/tasked/package.json": manifest(`"name": "tasked", "exports": "./src/index.ts"`),
  "libs/released/package.json": manifest(`"name": "released", "main": "./src/index.ts"`),
  "libs/released/vite.config.ts": `export default { run: { tasks: { "release:linux": { command: "node bin/bundle.ts" } } } };\n`,
};

/**
 * Expects findings only for libraries that no workspace, task or stack uses.
 * @hime5 msch.test.unused-workspaces.reports-unused-libraries
 */
const reportsLibrariesNothingDependsOn = Effect.gen(function* reportsLibrariesNothingDependsOn() {
  const root = yield* gitRepositoryWith(REPOSITORY);
  const files = yield* RepositoryFiles;
  const problems = yield* checkUnusedWorkspaces(root);
  const reported = pipe(
    problems,
    Arr.map(({ file, rule }) => `${rule} ${files.relative(root, file)}`),
  );

  expect(Arr.sort(reported, Str.Order)).toStrictEqual([
    "unused-workspace libs/self/package.json",
    "unused-workspace libs/unused/package.json",
  ]);
});

layer(Layer.merge(fixtureLayer, nodeServicesLayer))("workspaces that nothing uses", (it) => {
  it.effect(
    "reports private libraries without dependents, bins, deploy entries, release builds or task references",
    () => reportsLibrariesNothingDependsOn,
  );
});
