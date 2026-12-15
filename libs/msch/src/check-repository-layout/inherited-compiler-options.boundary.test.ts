import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkInheritedCompilerOptions } from "./inherited-compiler-options.ts";

/** @hime5 msch.test.inherited-compiler-options.root */
const ROOT = `{
  "compilerOptions": { "strict": true, "types": ["node"], "jsx": "react-jsx" }
}
`;

/** @hime5 msch.test.inherited-compiler-options.shared */
const SHARED = `{
  "extends": "../tsconfig.json",
  "compilerOptions": { "lib": ["ESNext", "DOM"] }
}
`;

/** @hime5 msch.test.inherited-compiler-options.repeating */
const REPEATING = `{
  "extends": "../../config/tsconfig",
  "compilerOptions": {
    "types": ["node"],
    "lib": ["ESNext", "DOM"],
    "jsx": "preserve"
  },
  "include": ["src"]
}
`;

/** @hime5 msch.test.inherited-compiler-options.own */
const OWN = `{
  "extends": "../../tsconfig.json",
  "compilerOptions": { "types": ["node", "vite/client"] }
}
`;

const locationsIn = Effect.fn("locationsIn")(function* locationsIn(
  contents: Readonly<Record<string, string>>,
) {
  const root = yield* gitRepositoryWith(contents);
  const files = yield* RepositoryFiles;
  const problems = yield* checkInheritedCompilerOptions(root);
  return pipe(
    problems,
    Arr.map(
      ({ file, line, column, rule }) => `${rule} ${files.relative(root, file)}:${line}:${column}`,
    ),
    (found) => Arr.sort(found, Str.Order),
  );
});

/** @hime5 msch.test.inherited-compiler-options.reports */
const reportsRepeatedOptions = Effect.gen(function* reportsRepeatedOptions() {
  const found = yield* locationsIn({
    "tsconfig.json": ROOT,
    "config/tsconfig.json": SHARED,
    "libs/web/tsconfig.json": REPEATING,
  });

  expect(found).toStrictEqual([
    "inherited-compiler-option libs/web/tsconfig.json:4:5",
    "inherited-compiler-option libs/web/tsconfig.json:5:5",
  ]);
});

/** @hime5 msch.test.inherited-compiler-options.accepts */
const acceptsOwnValues = Effect.gen(function* acceptsOwnValues() {
  const found = yield* locationsIn({ "tsconfig.json": ROOT, "apps/site/tsconfig.json": OWN });

  expect(found).toStrictEqual([]);
});

layer(fixtureLayer)("inherited compiler options", (it) => {
  it.effect(
    "reports compilerOptions that repeat what the configs they extend already give",
    () => reportsRepeatedOptions,
  );

  it.effect("accepts compilerOptions that change what they inherit", () => acceptsOwnValues);
});
