import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect } from "effect";
import { build as bundled } from "rolldown";
import { build } from "vite-plus/pack";
import { expect } from "vite-plus/test";

import { library } from "./library.ts";

/** @hime5 msch.test.pure-initializers.parts */
const PARTS = `
export const made = (fields) => {
  globalThis.console.debug("made");
  return { fields };
};
export const Base = (name) => {
  globalThis.console.debug("named");
  return class { name = name; };
};
globalThis.started = "statement kept";
export const Used = made({ label: "used part" });
export const Unused = made({ ...Used.fields, label: "unused part" });
export const Awaited = made(await Promise.resolve("awaited part"));
export class UnusedService extends Base("unused service") {}
`;

const consumerOf = Effect.fn(function* consumerOf(sideEffects: string) {
  const files = yield* RepositoryFiles;
  const directory = yield* directoryWith({
    "package.json": `{ "name": "parts", "type": "module", "sideEffects": ${sideEffects}, "exports": { ".": "./src/index.ts" } }\n`,
    "src/index.ts": PARTS,
    "consumer.js": 'import { Used } from "./dist/index.mjs";\nconsole.log(Used);\n',
  });
  const packs = yield* Effect.promise(() =>
    library({ directory, dts: false, publint: false, hooks: {} }),
  );
  yield* Effect.forEach(
    packs,
    (pack) =>
      Effect.promise(() =>
        build({ ...pack, exports: false, cwd: directory, config: false, logLevel: "silent" }),
      ),
    { concurrency: 1, discard: true },
  );
  const { output } = yield* Effect.promise(() =>
    bundled({ input: files.join(directory, "consumer.js"), write: false }),
  );
  const [{ code }] = output;
  return code;
});

/** @hime5 msch.test.pure-initializers.drops-unused */
const dropsUnused = Effect.gen(function* dropsUnused() {
  const code = yield* consumerOf("false");

  expect(code).toContain("used part");
  expect(code).not.toContain("unused part");
  expect(code).not.toContain("unused service");
});

/** @hime5 msch.test.pure-initializers.keeps-effects */
const keepsEffects = Effect.gen(function* keepsEffects() {
  const code = yield* consumerOf("false");

  expect(code).toContain("statement kept");
  expect(code).toContain("awaited part");
});

/** @hime5 msch.test.pure-initializers.leaves-effectful */
const leavesEffectful = Effect.gen(function* leavesEffectful() {
  const source = yield* consumerOf('["./src/index.ts"]');
  const built = yield* consumerOf('["./dist/index.mjs"]');
  const glob = yield* consumerOf('["*.mjs"]');
  const unclaimed = yield* consumerOf("true");

  expect(source).toContain("unused part");
  expect(built).toContain("unused part");
  expect(glob).toContain("unused part");
  expect(unclaimed).toContain("unused part");
});

layer(fixtureLayer)("the build of a library", (it) => {
  it.effect("lets a bundler drop each export that its caller does not use", () => dropsUnused);

  it.effect("keeps the statements and awaited values of a module in use", () => keepsEffects);

  it.effect("leaves a file alone that sideEffects lists or does not free", () => leavesEffectful);
});
