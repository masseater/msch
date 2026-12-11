import { layer } from "@effect/vitest";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkOracles } from "./index.ts";

/** @hime5 msch.test.no-copied-oracle-model.workspace-yaml */
const WORKSPACE_YAML = `packages:\n  - "libs/*"\n`;

/** @hime5 msch.test.no-copied-oracle-model.oracle-config */
const ORACLE_CONFIG = `export default { msch: { oracles: true } };\n`;

/** @hime5 msch.test.no-copied-oracle-model.slash-offset */
const SLASH_OFFSET = 1;

/** @hime5 msch.test.no-copied-oracle-model.branchy-prod */
const BRANCHY_PROD = `export const classify = (value: number): string => {
  if (value < 0) {
    return "negative";
  }
  if (value === 0) {
    return "zero";
  }
  if (value > 100) {
    return "large";
  }
  return "normal";
};
`;

const copiedModelProblems = Effect.fn("copiedModelProblems")(function* copiedModelProblems(
  entries: Readonly<Record<string, string>>,
) {
  const root = yield* directoryWith({
    "pnpm-workspace.yaml": WORKSPACE_YAML,
    ...entries,
  });
  const problems = yield* checkOracles(root);
  return pipe(
    problems,
    Arr.filter((problem) => problem.rule === "no-copied-oracle-model"),
    Arr.map((problem) => Str.slice(root.length + SLASH_OFFSET)(problem.file)),
  );
});

/** @hime5 msch.test.no-copied-oracle-model.rejects-copied */
const rejectsCopiedModel = Effect.gen(function* rejectsCopiedModel() {
  const found = yield* copiedModelProblems({
    "libs/kit/package.json": `{ "name": "kit", "exports": { ".": "./src/index.ts" } }`,
    "libs/kit/vite.config.ts": ORACLE_CONFIG,
    "libs/kit/src/index.ts": BRANCHY_PROD,
    "libs/kit/src/index.test.ts": `oracleProperty({
  owns: ["src/index.ts#classify"],
  model: (input: number): string => {
    if (input < 0) {
      return "negative";
    }
    if (input === 0) {
      return "zero";
    }
    if (input > 100) {
      return "large";
    }
    return "normal";
  },
});
`,
  });

  expect(found).toStrictEqual(["libs/kit/src/index.test.ts"]);
});

/** @hime5 msch.test.no-copied-oracle-model.accepts-independent */
const acceptsIndependentModel = Effect.gen(function* acceptsIndependentModel() {
  const found = yield* copiedModelProblems({
    "libs/kit/package.json": `{ "name": "kit", "exports": { ".": "./src/index.ts" } }`,
    "libs/kit/vite.config.ts": ORACLE_CONFIG,
    "libs/kit/src/index.ts": BRANCHY_PROD,
    "libs/kit/src/index.test.ts": `oracleProperty({
  owns: ["src/index.ts#classify"],
  model: (input: number): readonly string[] => {
    const allowed = new Map<number, string>([[0, "zero"]]);
    return [allowed.get(input) ?? "other", String(Math.sign(input))];
  },
});
`,
  });

  expect(found).toStrictEqual([]);
});

/** @hime5 msch.test.no-copied-oracle-model.skips-trivial */
const skipsTrivialFunctions = Effect.gen(function* skipsTrivialFunctions() {
  const found = yield* copiedModelProblems({
    "libs/kit/package.json": `{ "name": "kit", "exports": { ".": "./src/index.ts" } }`,
    "libs/kit/vite.config.ts": ORACLE_CONFIG,
    "libs/kit/src/index.ts": `export const double = (value: number): number => value + value;\n`,
    "libs/kit/src/index.test.ts": `oracleProperty({
  owns: ["src/index.ts#double"],
  model: (input: number): number => input + input,
});
`,
  });

  expect(found).toStrictEqual([]);
});

/** @hime5 msch.test.no-copied-oracle-model.rejects-delegated */
const rejectsDelegatedCopiedModel = Effect.gen(function* rejectsDelegatedCopiedModel() {
  const found = yield* copiedModelProblems({
    "libs/kit/package.json": `{ "name": "kit", "exports": { ".": "./src/index.ts" } }`,
    "libs/kit/vite.config.ts": ORACLE_CONFIG,
    "libs/kit/src/index.ts": BRANCHY_PROD,
    "libs/kit/src/index.test.ts": `const copiedSpec = (input: number): string => {
  if (input < 0) {
    return "negative";
  }
  if (input === 0) {
    return "zero";
  }
  if (input > 100) {
    return "large";
  }
  return "normal";
};
oracleProperty({
  owns: ["src/index.ts#classify"],
  model: (plan: { readonly value: number }): string => copiedSpec(plan.value),
});
`,
  });

  expect(found).toStrictEqual(["libs/kit/src/index.test.ts"]);
});

layer(fixtureLayer)("no-copied-oracle-model", (it) => {
  it.effect(
    "rejects a model that copies a branchy production function with renamed identifiers",
    () => rejectsCopiedModel,
  );

  it.effect(
    "rejects a copied model delegated through a thin local wrapper function",
    () => rejectsDelegatedCopiedModel,
  );

  it.effect(
    "accepts an independent specification model with different AST structure",
    () => acceptsIndependentModel,
  );

  it.effect(
    "skips trivial production functions with fewer than 3 branch/loop nodes",
    () => skipsTrivialFunctions,
  );
});
