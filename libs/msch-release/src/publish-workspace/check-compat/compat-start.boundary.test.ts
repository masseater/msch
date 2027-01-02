import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Exit, Layer, Record as Rec, pipe } from "effect";
import { expect } from "vite-plus/test";

import { CRASH, importsCleanly, loadsCleanly, requiresCleanly } from "./compat-start.ts";

/** @hime5 msch.test.compat-start.timeout */
const TIMEOUT = 60_000;

/** @hime5 msch.test.compat-start.entries */
const ENTRIES = {
  plain: "export const plain = 1;\n",
  second: 'export { plain } from "fixture/plain";\n',
  "missing-package": 'export * from "not-installed";\n',
  "missing-export": 'import { absent } from "fixture/plain";\nexport const found = absent;\n',
  "missing-later": 'const later = import("not-installed");\nexport const loading = later;\n',
  "needs-browser": "export const { title } = document;\n",
  exits: "process.exit(0);\n",
  hooks: Arr.join(
    [
      'import { registerHooks } from "node:module";\n',
      "registerHooks({\n",
      "  resolve: (specifier, context, next) => {\n",
      '    if (specifier === "not-installed") {\n',
      '      return next("fixture/plain", context);\n',
      "    }\n",
      "    return next(specifier, context);\n",
      "  },\n",
      "});\n",
    ],
    "",
  ),
} as const;

type Entry = keyof typeof ENTRIES;

/** @hime5 msch.test.compat-start.consumer */
const consumer = Effect.gen(function* consumer() {
  const files = pipe(
    Rec.toEntries(ENTRIES),
    Arr.map(([name, text]): readonly [string, string] => [
      `node_modules/fixture/${name}.mjs`,
      text,
    ]),
  );
  return yield* directoryWith({
    "package.json": '{"private":true,"type":"module"}\n',
    "node_modules/fixture/package.json":
      '{"name":"fixture","version":"1.0.0","type":"module","exports":{"./*":"./*.mjs"}}\n',
    "node_modules/fixture/tool.mjs": 'import "not-installed";\n',
    "node_modules/fixture/usage.mjs": 'console.error("fixture: usage: fixture <file>");\n',
    "node_modules/addon/index.js": "module.exports = {};\n",
    "node_modules/killed/index.js": 'process.kill(process.pid, "SIGKILL");\n',
    "node_modules/broken/package.json": '{"name":"broken","main":"broken.node"}\n',
    "node_modules/broken/broken.node": "no add-on\n",
    ...Rec.fromEntries(files),
  });
});

const importing = Effect.fn(function* importing(entries: readonly Entry[]) {
  const directory = yield* consumer;
  const exit = yield* importsCleanly({
    runtime: process.execPath,
    consumer: directory,
    specifiers: pipe(
      entries,
      Arr.map((entry) => `fixture/${entry}`),
    ),
  }).pipe(Effect.exit);
  return Exit.isSuccess(exit);
});

const starting = Effect.fn(function* starting(file: string) {
  const directory = yield* consumer;
  const exit = yield* loadsCleanly({
    runtime: process.execPath,
    consumer: directory,
    failure: CRASH,
    args: [`node_modules/fixture/${file}`, "--help"],
  }).pipe(Effect.exit);
  return Exit.isSuccess(exit);
});

const requiring = Effect.fn(function* requiring(specifiers: readonly string[]) {
  const directory = yield* consumer;
  const exit = yield* requiresCleanly({
    runtime: process.execPath,
    consumer: directory,
    specifiers,
  }).pipe(Effect.exit);
  return Exit.isSuccess(exit);
});

/** @hime5 msch.test.compat-start.entries-of-one-package */
const entriesOfOnePackageAreJudgedAsIfAlone = Effect.gen(
  function* entriesOfOnePackageAreJudgedAsIfAlone() {
    const loaded = {
      all: yield* importing(["plain", "second"]),
      none: yield* importing([]),
      browser: yield* importing(["needs-browser", "plain"]),
      missingPackage: yield* importing(["plain", "missing-package", "second"]),
      missingExport: yield* importing(["plain", "missing-export"]),
      missingLater: yield* importing(["missing-later", "plain"]),
      afterExit: yield* importing(["exits", "missing-package"]),
      cleanAfterExit: yield* importing(["exits", "plain"]),
      afterHooks: yield* importing(["hooks", "missing-package"]),
      cleanAfterHooks: yield* importing(["hooks", "plain"]),
    };

    expect(loaded).toStrictEqual({
      all: true,
      none: true,
      browser: true,
      missingPackage: false,
      missingExport: false,
      missingLater: false,
      afterExit: false,
      cleanAfterExit: true,
      afterHooks: false,
      cleanAfterHooks: true,
    });
  },
);

/** @hime5 msch.test.compat-start.bin-usage */
const aBinMayPrintItsUsageButNotCrash = Effect.gen(function* aBinMayPrintItsUsageButNotCrash() {
  const started = { usage: yield* starting("usage.mjs"), crash: yield* starting("tool.mjs") };

  expect(started).toStrictEqual({ usage: true, crash: false });
});

/** @hime5 msch.test.compat-start.add-ons */
const everyAddonHasToLoad = Effect.gen(function* everyAddonHasToLoad() {
  const loaded = {
    none: yield* requiring([]),
    addon: yield* requiring(["addon"]),
    missing: yield* requiring(["addon", "not-installed"]),
    broken: yield* requiring(["broken"]),
    killed: yield* requiring(["killed"]),
  };

  expect(loaded).toStrictEqual({
    none: true,
    addon: true,
    missing: false,
    broken: false,
    killed: false,
  });
});

layer(Layer.merge(fixtureLayer, nodeServicesLayer), { timeout: TIMEOUT })(
  "the start of a packed package in a consumer",
  (it) => {
    it.effect(
      "judges every entry as if it were imported alone",
      () => entriesOfOnePackageAreJudgedAsIfAlone,
      TIMEOUT,
    );

    it.effect(
      "fails when an add-on is missing, broken or ends the process",
      () => everyAddonHasToLoad,
      TIMEOUT,
    );

    it.effect(
      "lets a bin print its usage and fails when it crashes",
      () => aBinMayPrintItsUsageButNotCrash,
      TIMEOUT,
    );
  },
);
