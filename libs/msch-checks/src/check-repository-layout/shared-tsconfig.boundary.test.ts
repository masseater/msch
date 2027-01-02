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
const REPORTED = [
  {
    name: "a root tsconfig.json that extends nothing",
    contents: { "tsconfig.json": '{ "compilerOptions": { "strict": true } }\n' },
    reported: ["tsconfig.json"],
  },
  {
    name: "a root tsconfig.json and the file it extends",
    contents: {
      "tsconfig.json": '{ "extends": "./tsconfig.base.json" }\n',
      "tsconfig.base.json": '{ "extends": "./tsconfig.json" }\n',
    },
    reported: ["tsconfig.json", "tsconfig.base.json"],
  },
  {
    name: "a missing root tsconfig.json",
    contents: { "libs/kit/tsconfig.json": `{ "extends": "${BASE}" }\n` },
    reported: ["tsconfig.json"],
  },
  {
    name: "a file that only workspaces extend",
    contents: {
      "tsconfig.json": `{ "extends": "${BASE}", "include": ["*.ts"] }\n`,
      "tsconfig.base.json": '{ "compilerOptions": { "strict": true } }\n',
      "apps/site/tsconfig.json": '{ "extends": "../../tsconfig.base" }\n',
      "libs/kit/tsconfig.json": '{ "extends": "../../tsconfig.base.json" }\n',
      "libs/alone/tsconfig.json": '{ "compilerOptions": { "strict": true } }\n',
    },
    reported: ["tsconfig.base.json"],
  },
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

  it.effect.each(REPORTED)("reports $name", ({ contents, reported }) =>
    Effect.map(findingsIn(contents), (found) => {
      expect(found).toStrictEqual(
        pipe(
          reported,
          Arr.map((file) => `shared-tsconfig ${file}`),
        ),
      );
    }),
  );
});
