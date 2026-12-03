import { fileURLToPath } from "node:url";

import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { Array as Arr, Effect, Layer, Schema, Stream, String as Str, pipe } from "effect";
import { ChildProcess } from "effect/process";
import { expect } from "vite-plus/test";

import { lint } from "#/features/define-lint-preset/index.ts";
import { directoryWith, fixtureLayer } from "#/shared/lib/repository.test.support.ts";

const OXLINT = fileURLToPath(new URL("./bin/oxlint", import.meta.resolve("oxlint/package.json")));
const PLUGIN = fileURLToPath(new URL("./baseline-rules.ts", import.meta.url));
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

const UNGUARDED = "export const adapter = () => navigator.gpu.requestAdapter();\n";
const GUARDED = `export const adapter = () => {
  if (!("gpu" in navigator)) {
    return Promise.resolve(null);
  }
  return navigator.gpu.requestAdapter();
};
`;

const flagsUnguarded = Effect.gen(function* flagsUnguarded() {
  const findings = yield* findingsIn(UNGUARDED);

  expect(findings).toStrictEqual([expect.stringContaining("use-baseline")]);
});

const allowsGuarded = Effect.gen(function* allowsGuarded() {
  const findings = yield* findingsIn(GUARDED);

  expect(findings).toStrictEqual([]);
});

layer(Layer.merge(fixtureLayer, nodeServicesLayer))("baseline rules", (it) => {
  it.effect("reports a Web API that is not widely available", () => flagsUnguarded);

  it.effect("skips a Web API that the module checks for first", () => allowsGuarded);
});
