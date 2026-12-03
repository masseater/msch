import { fileURLToPath } from "node:url";

import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { Array as Arr, Effect, Layer, Schema, Stream, String as Str, pipe } from "effect";
import { ChildProcess } from "effect/process";
import { expect, it as test } from "vite-plus/test";

import { directoryWith, fixtureLayer } from "#/shared/lib/repository.test.support.ts";

import { lint } from "./preset.ts";

const OXLINT = fileURLToPath(new URL("./bin/oxlint", import.meta.resolve("oxlint/package.json")));
const RULE = "import/no-unassigned-import";

const Config = Schema.fromJsonString(Schema.Unknown);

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

const allowsStylesheets = Effect.gen(function* allowsStylesheets() {
  const findings = yield* findingsIn('import "./theme.css";\n');

  expect(findings).toStrictEqual([]);
});

const allowsMetadataPolyfill = Effect.gen(function* allowsMetadataPolyfill() {
  const findings = yield* findingsIn('import "reflect-metadata";\n');

  expect(findings).toStrictEqual([]);
});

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
