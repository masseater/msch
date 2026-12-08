import { fileURLToPath } from "node:url";

import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Layer, Schema, Stream, String as Str, pipe } from "effect";
import { ChildProcess } from "effect/process";
import { expect } from "vite-plus/test";

import { lint } from "#/features/define-lint-preset/index.ts";

/**
 * Path of the installed oxlint binary that runs the rule.
 * @hime5 msch.test.baseline-rules.oxlint
 */
const OXLINT = fileURLToPath(new URL("./bin/oxlint", import.meta.resolve("oxlint/package.json")));

/**
 * Path of the JS plugin module that defines the baseline rule.
 * @hime5 msch.test.baseline-rules.plugin
 */
const PLUGIN = fileURLToPath(new URL("./baseline-rules.ts", import.meta.url));

/**
 * Name of the rule that flags web APIs outside Baseline.
 * @hime5 msch.test.baseline-rules.rule
 */
const RULE = "baseline-js/use-baseline";

/** Encodes the oxlint configuration as JSON text. */
const Config = Schema.fromJsonString(Schema.Unknown);

/** Lints a source text with only the baseline rule enabled and returns its findings. */
const findingsIn = Effect.fn("findingsIn")(function* findingsIn(source: string) {
  const config = yield* Schema.encodeEffect(Config)({
    plugins: [],
    jsPlugins: [{ name: "baseline-js", specifier: PLUGIN }],
    rules: { [RULE]: lint.rules[RULE] },
  });
  const root = yield* directoryWith({ ".oxlintrc.json": config, "entry.ts": source });
  const handle = yield* ChildProcess.make(
    process.execPath,
    [OXLINT, "--format", "unix", "entry.ts"],
    { cwd: root, extendEnv: false, env: { LANG: "C" }, stdin: "ignore" },
  );
  const [output] = yield* Effect.all(
    [handle.stdout.pipe(Stream.decodeText(), Stream.mkString), handle.exitCode],
    { concurrency: "unbounded" },
  );
  return pipe(Str.split(output, "\n"), Arr.filter(Str.includes("use-baseline")));
}, Effect.scoped);

/**
 * Source that calls WebGPU without checking it exists, which the rule must flag.
 * @hime5 msch.test.baseline-rules.unguarded
 */
const UNGUARDED = "export const adapter = () => navigator.gpu.requestAdapter();\n";

/**
 * Source that checks for WebGPU before calling it, which the rule must accept.
 * @hime5 msch.test.baseline-rules.guarded
 */
const GUARDED = `export const adapter = () => {
  if (!("gpu" in navigator)) {
    return Promise.resolve(null);
  }
  return navigator.gpu.requestAdapter();
};
`;

/**
 * Checks that a WebGPU call without a feature check is reported.
 * @hime5 msch.test.baseline-rules.flags-unguarded
 */
const flagsUnguarded = Effect.gen(function* flagsUnguarded() {
  const findings = yield* findingsIn(UNGUARDED);

  expect(findings).toStrictEqual([expect.stringContaining("use-baseline")]);
});

/**
 * Checks that a WebGPU call behind a feature check is not reported.
 * @hime5 msch.test.baseline-rules.allows-guarded
 */
const allowsGuarded = Effect.gen(function* allowsGuarded() {
  const findings = yield* findingsIn(GUARDED);

  expect(findings).toStrictEqual([]);
});

layer(Layer.merge(fixtureLayer, nodeServicesLayer))("baseline rules", (it) => {
  it.effect("reports a Web API that is not widely available", () => flagsUnguarded);

  it.effect("skips a Web API that the module checks for first", () => allowsGuarded);
});
