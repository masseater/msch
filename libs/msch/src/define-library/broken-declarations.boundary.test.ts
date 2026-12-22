import { layer } from "@effect/vitest";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect, Exit } from "effect";
import { expect } from "vite-plus/test";

import { brokenDeclarations } from "./broken-declarations.ts";

/** @hime5 msch.test.broken-declarations.tsconfig */
const TSCONFIG = `{ "compilerOptions": { "skipLibCheck": true, "types": [] } }\n`;

/** @hime5 msch.test.broken-declarations.names-undeclared-type */
const namesUndeclaredType = Effect.gen(function* namesUndeclaredType() {
  const root = yield* directoryWith({
    "tsconfig.json": TSCONFIG,
    "dist/index.d.mts": "export declare const read: () => Hidden;\n",
  });
  const error = yield* Effect.flip(brokenDeclarations(root, [`${root}/dist/index.d.mts`]));

  expect(error.message).toContain("dist/index.d.mts: Cannot find name 'Hidden'.");
});

/** @hime5 msch.test.broken-declarations.accepts-declared-type */
const acceptsDeclaredType = Effect.gen(function* acceptsDeclaredType() {
  const root = yield* directoryWith({
    "tsconfig.json": TSCONFIG,
    "dist/index.d.mts":
      "interface Shown { readonly a: 1 }\nexport declare const read: () => Shown;\n",
  });
  const found = yield* Effect.exit(brokenDeclarations(root, [`${root}/dist/index.d.mts`]));

  expect(Exit.isSuccess(found)).toBe(true);
});

layer(fixtureLayer)("brokenDeclarations", (it) => {
  it.effect("names the file and the type that nothing declares", () => namesUndeclaredType);

  it.effect("accepts declarations whose types are all declared", () => acceptsDeclaredType);
});
