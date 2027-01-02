import { layer } from "@effect/vitest";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect } from "effect";
import { expect } from "vite-plus/test";

import { usedDependencies } from "./used-dependencies.ts";

const installed = (name: string, bin: string): string =>
  `{ "name": "${name}", "version": "1.0.0", "bin": { "${bin}": "./cli.js" } }`;

/** @hime5 msch.test.used-dependencies.config */
const CONFIG = `const page = "https://a.example";

const vitals = \`flow \${page} --report-dir report || echo "missed"\`;

export default library({
  presets: { "published-library": { installSize: "1 MB" } },
  run: {
    tasks: {
      grammar: "langium",
      checks: { command: ["mkdir -p out && env MODE=ci vp exec tidy out", vitals] },
    },
  },
});
`;

/** @hime5 msch.test.used-dependencies.repository */
const REPOSITORY: Readonly<Record<string, string>> = {
  "package.json": `{ "name": "root", "devDependencies": { "shared-cli": "1.0.0", "top": "1.0.0" } }`,
  "pnpm-workspace.yaml": "packages:\n  - .\n  - libs/*\n",
  "node_modules/shared-cli/package.json": installed("shared-cli", "tidy"),
  "node_modules/top/package.json": installed("top", "top"),
  "upstream/top.js": `require("./other");\n`,
  "libs/kit/package.json": `{ "name": "kit", "dependencies": { "copied": "1.0.0", "idle": "1.0.0" }, "devDependencies": { "grammar-cli": "1.0.0", "vitals": "1.0.0" } }`,
  "libs/kit/node_modules/grammar-cli/package.json": installed("grammar-cli", "langium"),
  "libs/kit/node_modules/vitals/package.json": installed("vitals", "flow"),
  "libs/kit/node_modules/idle/package.json": installed("idle", "idle"),
  "libs/kit/vite.config.ts": CONFIG,
  "libs/kit/upstream/copy/index.ts": `import { copied } from "copied/deep";\nexport { copied };\n`,
};

/** @hime5 msch.test.used-dependencies.finds */
const findsUsedDependencies = Effect.gen(function* findsUsedDependencies() {
  const root = yield* gitRepositoryWith(REPOSITORY);
  const found = yield* usedDependencies(root);

  expect(found).toStrictEqual([
    { directory: "", names: ["shared-cli"] },
    { directory: "libs/kit", names: ["copied", "grammar-cli", "vitals"] },
  ]);
});

layer(fixtureLayer)("usedDependencies", (it) => {
  it.effect(
    "finds the packages whose commands the tasks run and the packages that the copies in upstream/ import",
    () => findsUsedDependencies,
  );
});
