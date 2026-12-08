import { fileURLToPath } from "node:url";

import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Layer, Schema, Stream, String as Str, pipe } from "effect";
import { ChildProcess } from "effect/process";
import { expect } from "vite-plus/test";

import { lint } from "#/features/define-lint-preset/index.ts";

/** @hime5 msch.test.baseline-rules.oxlint Path of the installed oxlint binary that runs the rule. */
const OXLINT = fileURLToPath(new URL("./bin/oxlint", import.meta.resolve("oxlint/package.json")));

/** @hime5 msch.test.baseline-rules.plugin Path of the JS plugin module that defines the baseline rule. */
const PLUGIN = fileURLToPath(new URL("./baseline-rules.ts", import.meta.url));

/** @hime5 msch.test.baseline-rules.rule Name of the rule that flags web APIs outside Baseline. */
const RULE = "baseline-js/use-baseline";

const Config = Schema.fromJsonString(Schema.Unknown);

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

/** @hime5 msch.test.baseline-rules.unguarded Source that calls WebGPU without checking it exists, which the rule must flag. */
const UNGUARDED = "export const adapter = () => navigator.gpu.requestAdapter();\n";

/** @hime5 msch.test.baseline-rules.guarded Source that checks for WebGPU before calling it, which the rule must accept. */
const GUARDED = `export const adapter = () => {
  if (!("gpu" in navigator)) {
    return Promise.resolve(null);
  }
  return navigator.gpu.requestAdapter();
};
`;

/** @hime5 msch.test.baseline-rules.flags-unguarded Checks that a WebGPU call without a feature check is reported. */
const flagsUnguarded = Effect.gen(function* flagsUnguarded() {
  const findings = yield* findingsIn(UNGUARDED);

  expect(findings).toStrictEqual([expect.stringContaining("use-baseline")]);
});

/** @hime5 msch.test.baseline-rules.allows-guarded Checks that a WebGPU call behind a feature check is not reported. */
const allowsGuarded = Effect.gen(function* allowsGuarded() {
  const findings = yield* findingsIn(GUARDED);

  expect(findings).toStrictEqual([]);
});

layer(Layer.merge(fixtureLayer, nodeServicesLayer))("baseline rules", (it) => {
  it.effect("reports a Web API that is not widely available", () => flagsUnguarded);

  it.effect("skips a Web API that the module checks for first", () => allowsGuarded);
});
