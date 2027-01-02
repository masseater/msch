import { layer } from "@effect/vitest";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Exit, String as Str } from "effect";
import { expect } from "vite-plus/test";

import { brokenDeclarations } from "./broken-declarations.ts";

/** @hime5 msch.test.broken-declarations.tsconfig */
const TSCONFIG = `{ "compilerOptions": { "skipLibCheck": true, "types": [] } }\n`;

const judged = (root: string): ReturnType<typeof brokenDeclarations> => {
  const entry = `${root}/dist/index.d.mts`;
  return brokenDeclarations(root, { files: [entry], entries: [entry] });
};

/** @hime5 msch.test.broken-declarations.names-undeclared-type */
const namesUndeclaredType = Effect.gen(function* namesUndeclaredType() {
  const root = yield* directoryWith({
    "tsconfig.json": TSCONFIG,
    "dist/index.d.mts": "export declare const read: () => Hidden;\n",
  });
  const error = yield* Effect.flip(judged(root));

  expect(error.message).toContain("dist/index.d.mts: Cannot find name 'Hidden'.");
});

/** @hime5 msch.test.broken-declarations.accepts-declared-type */
const acceptsDeclaredType = Effect.gen(function* acceptsDeclaredType() {
  const root = yield* directoryWith({
    "tsconfig.json": TSCONFIG,
    "dist/index.d.mts":
      "interface Shown { readonly a: 1 }\nexport declare const read: () => Shown;\n",
  });
  const found = yield* Effect.exit(judged(root));

  expect(Exit.isSuccess(found)).toBe(true);
});

/** @hime5 msch.test.broken-declarations.names-any-exports */
const namesAnyExports = Effect.gen(function* namesAnyExports() {
  const root = yield* directoryWith({
    "tsconfig.json": TSCONFIG,
    "dist/part.d.mts": "export declare const hidden: any;\nexport declare const typed: unknown;\n",
    "dist/index.d.mts":
      'export { hidden as shown, typed } from "./part.mjs";\nexport type Loose = any;\nexport type Strict = string;\nexport declare const read: (given: any) => any;\nexport declare class Box<T = any> { readonly value: T }\ndeclare const fallback: any;\nexport default fallback;\n',
  });
  const error = yield* Effect.flip(judged(root));

  expect(Arr.tailNonEmpty(Str.split(error.message, "\n"))).toStrictEqual([
    "dist/index.d.mts: shown",
    "dist/index.d.mts: Loose",
    "dist/index.d.mts: default",
  ]);
});

/** @hime5 msch.test.broken-declarations.judges-each-meaning */
const judgesEachMeaning = Effect.gen(function* judgesEachMeaning() {
  const root = yield* directoryWith({
    "tsconfig.json": TSCONFIG,
    "dist/index.d.mts":
      "export declare namespace OnlyTypes { type Inner = string }\nexport interface Merged { readonly a: 1 }\nexport declare namespace Merged { type Inner = string }\nexport declare const LooseType: string;\nexport type LooseType = any;\nexport declare const LooseValue: any;\nexport type LooseValue = string;\nexport declare const Both: string;\nexport type Both = string;\n",
  });
  const error = yield* Effect.flip(judged(root));

  expect(Arr.tailNonEmpty(Str.split(error.message, "\n"))).toStrictEqual([
    "dist/index.d.mts: LooseType",
    "dist/index.d.mts: LooseValue",
  ]);
});

layer(fixtureLayer)("brokenDeclarations", (it) => {
  it.effect("names the file and the type that nothing declares", () => namesUndeclaredType);

  it.effect("names each export of an entry whose type is any", () => namesAnyExports);

  it.effect(
    "judges the value and the type of one name apart, and no namespace that holds only types",
    () => judgesEachMeaning,
  );

  it.effect("accepts declarations whose types are all declared", () => acceptsDeclaredType);
});
