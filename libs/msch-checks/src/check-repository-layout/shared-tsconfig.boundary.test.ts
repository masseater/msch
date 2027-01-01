import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkSharedTsconfig } from "./shared-tsconfig.ts";

/** @hime5 msch.test.shared-tsconfig.base */
const BASE = "@r_masseater/msch/tsconfig";

const findingsIn = Effect.fn(function* findingsIn(contents: Readonly<Record<string, string>>) {
  const root = yield* gitRepositoryWith(contents);
  const files = yield* RepositoryFiles;
  const problems = yield* checkSharedTsconfig(root);
  return pipe(
    problems,
    Arr.map(({ file, rule }) => `${rule} ${files.relative(root, file)}`),
  );
});

/** @hime5 msch.test.shared-tsconfig.accepted */
const ACCEPTED: readonly Readonly<Record<string, string>>[] = [
  { "tsconfig.json": `{ "extends": "${BASE}", "include": ["*.ts"] }\n` },
  { "tsconfig.json": `{\n  // shared options\n  "extends": "${BASE}",\n}\n` },
  { "tsconfig.json": `{ "extends": ["@acme/tsconfig/strict", "${BASE}"] }\n` },
  {
    "tsconfig.json": '{ "extends": "./tsconfig.base.json" }\n',
    "tsconfig.base.json": `{ "extends": "${BASE}", "compilerOptions": { "types": ["node"] } }\n`,
  },
];

/** @hime5 msch.test.shared-tsconfig.reported */
const REPORTED: readonly Readonly<Record<string, string>>[] = [
  { "tsconfig.json": '{ "compilerOptions": { "strict": true } }\n' },
  {
    "tsconfig.json": '{ "extends": "./tsconfig.base.json" }\n',
    "tsconfig.base.json": '{ "extends": "./tsconfig.json" }\n',
  },
  { "libs/kit/tsconfig.json": `{ "extends": "${BASE}" }\n` },
];

layer(fixtureLayer)("shared tsconfig", (it) => {
  it.effect("accepts a root tsconfig.json whose extends lead to the one of msch", () =>
    Effect.gen(function* acceptsReached() {
      const found = yield* Effect.forEach(ACCEPTED, (contents) => findingsIn(contents), {
        concurrency: 1,
      });

      expect(Arr.flatten(found)).toStrictEqual([]);
    }),
  );

  it.effect("reports a root tsconfig.json whose extends never lead to the one of msch", () =>
    Effect.gen(function* reportsUnreached() {
      const found = yield* Effect.forEach(REPORTED, (contents) => findingsIn(contents), {
        concurrency: 1,
      });

      expect(found).toStrictEqual(
        pipe(
          REPORTED,
          Arr.map(() => ["shared-tsconfig tsconfig.json"]),
        ),
      );
    }),
  );
});
