import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Layer, pipe } from "effect";
import { expect } from "vite-plus/test";

import { needlessExceptions } from "./impure-exceptions.ts";

const findingsFor = Effect.fn(function* findingsFor(impure: string) {
  const files = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({
    "package.json": '{ "name": "acme", "private": true }\n',
    "pnpm-workspace.yaml": "packages:\n  - libs/*\n",
    "tsconfig.json": '{ "compilerOptions": { "strict": true }, "include": ["libs"] }\n',
    "libs/app/package.json": '{ "name": "@acme/app" }\n',
    "libs/app/vite.config.ts": `export default {\n  msch: {\n    lint: {\n      impure: {\n        ${impure},\n      },\n    },\n  },\n};\n`,
    "libs/app/src/render/draw.ts":
      "const scene = { turns: 0 };\nexport const turn = (): void => { scene.turns += 1; };\n",
    "libs/app/src/render/angle.ts": "export const half = (angle: number): number => angle / 2;\n",
    "libs/app/src/render/draw.test.ts": "export const check = (): void => {};\n",
  });
  const problems = yield* needlessExceptions(root);
  return pipe(
    problems,
    Arr.map(({ rule, file, line }) => `${rule} ${files.relative(root, file)}:${String(line)}`),
  );
});

/** @hime5 msch.test.impure-exceptions.found */
const FOUND = ["impure-exception libs/app/vite.config.ts:5"];

layer(Layer.merge(fixtureLayer, nodeServices))("needlessExceptions", (it) => {
  it.effect.each([
    '"": ["src/render/**/*.ts"]',
    '" ": ["src/render/**/*.ts"]',
    '"changes the scene in one frame": ["src/gone/**/*.ts"]',
    '"changes the scene in one frame": ["src/render/angle.ts"]',
    '"changes the scene in one frame": ["src/render/draw.test.ts"]',
    '"changes the scene in one frame": ["src/render/draw.ts", "src/render/angle.ts"]',
  ])("finds %s", (impure) =>
    Effect.gen(function* findsNeedless() {
      const found = yield* findingsFor(impure);

      expect(found).toStrictEqual(FOUND);
    }),
  );

  it.effect("accepts a glob with one file that breaks the rule", () =>
    Effect.gen(function* acceptsNeeded() {
      const found = yield* findingsFor('"changes the scene in one frame": ["src/render/**/*.ts"]');

      expect(found).toStrictEqual([]);
    }),
  );
});
