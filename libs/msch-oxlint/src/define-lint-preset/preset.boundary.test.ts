import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { findPackageJson } from "@r_masseater/pnpm-files/node";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Layer, Option, Schema, Stream, String as Str, pipe } from "effect";
import { ChildProcess } from "effect/process";
import { dirname, join } from "pathe";
import { expect } from "vite-plus/test";

import { lint } from "./preset.ts";

/** @hime5 msch.test.preset.oxlint-binary */
const OXLINT = pipe(
  findPackageJson("oxlint", import.meta.url),
  Option.map((file) => join(dirname(file), "bin/oxlint")),
  Option.getOrThrow,
);

/** @hime5 msch.test.preset.unassigned-import-rule */
const RULE = "import/no-unassigned-import";

/** @hime5 msch.test.preset.config */
const Config = Schema.fromJsonString(Schema.Unknown);

const findingsIn = Effect.fn(function* findingsIn(source: string) {
  const config = yield* Schema.encodeEffect(Config)({
    plugins: ["import"],
    rules: { [RULE]: lint.rules[RULE] },
  });
  const root = yield* directoryWith({
    ".oxlintrc.json": config,
    "entry.ts": source,
    "theme.css": "",
    "polyfill.ts": "",
  });
  const handle = yield* ChildProcess.make(
    process.execPath,
    [OXLINT, "--format", "unix", "entry.ts"],
    {
      cwd: root,
      extendEnv: false,
      env: { LANG: "C" },
      stdin: "ignore",
    },
  );
  const [output] = yield* Effect.all(
    [handle.stdout.pipe(Stream.decodeText(), Stream.mkString), handle.exitCode],
    { concurrency: "unbounded" },
  );
  return pipe(Str.split(output, "\n"), Arr.filter(Str.includes("no-unassigned-import")));
}, Effect.scoped);

/** @hime5 msch.test.preset.allows-stylesheets */
const allowsStylesheets = Effect.gen(function* allowsStylesheets() {
  const findings = yield* findingsIn('import "./theme.css";\n');

  expect(findings).toStrictEqual([]);
});

/** @hime5 msch.test.preset.allows-metadata-polyfill */
const allowsMetadataPolyfill = Effect.gen(function* allowsMetadataPolyfill() {
  const findings = yield* findingsIn('import "reflect-metadata";\n');

  expect(findings).toStrictEqual([]);
});

/** @hime5 msch.test.preset.allows-vpa-tools */
const allowsVpaTools = Effect.gen(function* allowsVpaTools() {
  const findings = yield* findingsIn('import "@r_masseater/vpa-git-hooks";\n');

  expect(findings).toStrictEqual([]);
});

/** @hime5 msch.test.preset.flags-script-side-effects */
const flagsScriptSideEffects = Effect.gen(function* flagsScriptSideEffects() {
  const findings = yield* findingsIn('import "./polyfill.ts";\n');

  expect(findings).toStrictEqual([expect.stringContaining("no-unassigned-import")]);
});

layer(Layer.merge(fixtureLayer, nodeServicesLayer))("lint preset imports", (it) => {
  it.effect("lets a module import a stylesheet for its side effect", () => allowsStylesheets);

  it.effect("lets a module load the reflect-metadata polyfill", () => allowsMetadataPolyfill);

  it.effect("lets a config load a vpa tool that types its key", () => allowsVpaTools);

  it.effect(
    "still reports a script imported only for its side effects",
    () => flagsScriptSideEffects,
  );
});
