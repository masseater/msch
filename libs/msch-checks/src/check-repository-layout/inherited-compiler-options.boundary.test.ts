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

const locationsIn = Effect.fn(function* locationsIn(contents: Readonly<Record<string, string>>) {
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

/** @hime5 msch.test.inherited-compiler-options.installed */
const INSTALLED: Readonly<Record<string, string>> = {
  "node_modules/@acme/config/package.json":
    '{ "name": "@acme/config", "exports": { "./tsconfig": "./base.json" } }\n',
  "node_modules/@acme/config/base.json":
    '{ "compilerOptions": { "strict": true, "target": "ESNext" } }\n',
  "config/loose.json": '{ "compilerOptions": { "strict": false, "jsx": "react-jsx" } }\n',
};

/** @hime5 msch.test.inherited-compiler-options.reports-installed */
const reportsOptionsOfAPackage = Effect.gen(function* reportsOptionsOfAPackage() {
  const found = yield* locationsIn({
    ...INSTALLED,
    "tsconfig.json":
      '{\n  "extends": "@acme/config/tsconfig",\n  "compilerOptions": {\n    "target": "ESNext",\n    "strict": false\n  }\n}\n',
    "libs/web/tsconfig.json":
      '{\n  "extends": "../../tsconfig.json",\n  "compilerOptions": {\n    "strict": false,\n    "target": "ESNext"\n  }\n}\n',
  });

  expect(found).toStrictEqual([
    "inherited-compiler-option libs/web/tsconfig.json:4:5",
    "inherited-compiler-option libs/web/tsconfig.json:5:5",
    "inherited-compiler-option tsconfig.json:4:5",
  ]);
});

/** @hime5 msch.test.inherited-compiler-options.reports-list */
const readsListedBasesInOrder = Effect.gen(function* readsListedBasesInOrder() {
  const found = yield* locationsIn({
    ...INSTALLED,
    "tsconfig.json":
      '{\n  "extends": ["./config/loose.json", "@acme/config/tsconfig"],\n  "compilerOptions": {\n    "strict": true,\n    "jsx": "react-jsx",\n    "target": "ES2024"\n  }\n}\n',
    "libs/web/tsconfig.json":
      '{\n  "extends": ["@acme/config/tsconfig", "../../config/loose.json"],\n  "compilerOptions": { "strict": true }\n}\n',
  });

  expect(found).toStrictEqual([
    "inherited-compiler-option tsconfig.json:4:5",
    "inherited-compiler-option tsconfig.json:5:5",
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

  it.effect(
    "reports compilerOptions that repeat a config which extends names in an installed package",
    () => reportsOptionsOfAPackage,
  );

  it.effect(
    "reads a list of configs in extends, where a later one wins over an earlier one",
    () => readsListedBasesInOrder,
  );

  it.effect("accepts compilerOptions that change what they inherit", () => acceptsOwnValues);
});
