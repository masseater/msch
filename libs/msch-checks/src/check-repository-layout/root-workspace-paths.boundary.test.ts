import { layer } from "@effect/vitest";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkRootWorkspacePaths } from "./root-workspace-paths.ts";

/** @hime5 msch.test.root-workspace-paths.config */
const CONFIG = `import { defineConfig, definePreset } from "@r_masseater/msch";

export default defineConfig({
  presets: {
    "local/writers-only": definePreset({
      reason: "only the writer files change the database",
      parts: {
        lint: {
          overrides: [
            {
              files: ["apps/web/src/**/*.ts"],
              excludeFiles: ["apps/web/src/**/*-writer.server.ts"],
              rules: { "msch-lint/db-writes-in-writers": "error" },
            },
          ],
        },
        run: { tasks: { seed: "node apps/web/bin/seed.ts" } },
      },
    }),
  },
  lint: { ignorePatterns: ["apps/web/old/**"] },
});
`;

/** @hime5 msch.test.root-workspace-paths.leaves-lint-rules */
const leavesLintRules = Effect.gen(function* leavesLintRules() {
  const root = yield* gitRepositoryWith({
    "package.json": '{ "name": "acme", "private": true }\n',
    "pnpm-workspace.yaml": "packages:\n  - apps/*\n",
    "apps/web/package.json": '{ "name": "web", "private": true }\n',
    "vite.config.ts": CONFIG,
  });
  const problems = yield* checkRootWorkspacePaths(root);

  const lines = Str.split("\n")(CONFIG);

  expect(
    pipe(
      problems,
      Arr.flatMap(({ line }) => pipe(lines, Arr.take(line), Arr.last, Option.toArray)),
      Arr.map(Str.trim),
    ),
  ).toStrictEqual([
    'run: { tasks: { seed: "node apps/web/bin/seed.ts" } },',
    'lint: { ignorePatterns: ["apps/web/old/**"] },',
  ]);
});

layer(fixtureLayer)("root workspace paths", (it) => {
  it.effect(
    "reports what one workspace needs, and leaves the files of the lint rules of a local preset",
    () => leavesLintRules,
  );
});
