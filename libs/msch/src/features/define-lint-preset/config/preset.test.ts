import { fileURLToPath } from "node:url";

import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Layer, Schema, Stream, String as Str, pipe } from "effect";
import { ChildProcess } from "effect/process";
import { expect, it as test } from "vite-plus/test";

import { lint } from "./preset.ts";

/**
 * Path of the installed oxlint executable the test runs.
 * @hime5 msch.test.preset.oxlint-binary
 */
const OXLINT = fileURLToPath(new URL("./bin/oxlint", import.meta.resolve("oxlint/package.json")));

/**
 * Lint rule about bare side-effect imports whose preset setting is checked.
 * @hime5 msch.test.preset.unassigned-import-rule
 */
const RULE = "import/no-unassigned-import";

/** Codec that writes the oxlint configuration as JSON text. */
const Config = Schema.fromJsonString(Schema.Unknown);

/**
 * Runs oxlint with the preset's setting of the rule on a source file and returns the lines it
 * reports for that rule.
 */
const findingsIn = Effect.fn("findingsIn")(function* findingsIn(source: string) {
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

/**
 * Checks that a bare stylesheet import is not reported.
 * @hime5 msch.test.preset.allows-stylesheets
 */
const allowsStylesheets = Effect.gen(function* allowsStylesheets() {
  const findings = yield* findingsIn('import "./theme.css";\n');

  expect(findings).toStrictEqual([]);
});

/**
 * Checks that the reflect-metadata polyfill import is not reported.
 * @hime5 msch.test.preset.allows-metadata-polyfill
 */
const allowsMetadataPolyfill = Effect.gen(function* allowsMetadataPolyfill() {
  const findings = yield* findingsIn('import "reflect-metadata";\n');

  expect(findings).toStrictEqual([]);
});

/**
 * Checks that a bare import of a script module is reported.
 * @hime5 msch.test.preset.flags-script-side-effects
 */
const flagsScriptSideEffects = Effect.gen(function* flagsScriptSideEffects() {
  const findings = yield* findingsIn('import "./polyfill.ts";\n');

  expect(findings).toStrictEqual([expect.stringContaining("no-unassigned-import")]);
});

layer(Layer.merge(fixtureLayer, nodeServicesLayer))("lint preset imports", (it) => {
  it.effect("lets a module import a stylesheet for its side effect", () => allowsStylesheets);

  it.effect("lets a module load the reflect-metadata polyfill", () => allowsMetadataPolyfill);

  it.effect(
    "still reports a script imported only for its side effects",
    () => flagsScriptSideEffects,
  );
});

test("turns off missing-pipeable-signature, which reports every exported Effect UI component", () => {
  expect(lint.rules["effecttsgo/missing-pipeable-signature"]).toBe("off");
});
