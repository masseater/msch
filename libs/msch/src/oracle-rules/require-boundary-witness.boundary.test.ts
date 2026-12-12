import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { requireBoundaryWitness } from "./require-boundary-witness.ts";

RuleTester.describe = (text, run): void => {
  describe(text, () => {
    run();
  });
};
RuleTester.it = (text, run): void => {
  it(text, () => {
    run();
  });
};

/** @hime5 msch.test.oracle-rules.require-boundary-witness.tester */
const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

/** @hime5 msch.test.oracle-rules.require-boundary-witness.one-error */
const ONE_ERROR = 1;

const reported = (code: string): { readonly code: string; readonly errors: number } => ({
  code,
  errors: ONE_ERROR,
});

tester.run("require-boundary-witness", requireBoundaryWitness, {
  valid: [
    'import { spawnSync } from "node:child_process";\ntest("runs cli", () => { spawnSync("echo", ["ok"]); });\n',
    'import { readFileSync } from "node:fs";\nconst loadCorpus = () => readFileSync("fixture.json", "utf8");\nit.effect("reads corpus", () => { loadCorpus(); });\n',
    'import { SELF } from "cloudflare:test";\nit.live("hits worker", async () => { await SELF.fetch("https://example.com"); });\n',
    'import { readFileSync } from "node:fs";\nit.each(["a", "b"])("reads %s", (name) => { readFileSync(name, "utf8"); });\n',
    'import { build } from "vite";\ntest.each([1])("bundles", async () => { await build({}); });\n',
    'import { layer as nodeServices } from "@effect/platform-node/NodeServices";\nimport { layer } from "@effect/vitest";\nimport { runCli } from "./cli.ts";\nlayer(nodeServices)("cli boundary", (it) => { it.effect("runs with node layer", () => runCli()); });\n',
    'import { nodeRepositoryFiles } from "@r_masseater/repo-kit/node-repository-files";\nimport { layer } from "@effect/vitest";\nlayer(nodeRepositoryFiles)("repo files", (it) => { it.effect("reads repo", () => work()); });\n',
    'import { ChildProcess } from "effect/process";\nimport { it } from "@effect/vitest";\nit.effect("spawns process", () => ChildProcess.make("echo", ["ok"]));\n',
    'import { FetchHttpClient } from "effect/http";\nimport { ManagedRuntime } from "effect";\nimport { test } from "vite-plus/test";\nconst client = ManagedRuntime.make(FetchHttpClient.layer);\ntest("sends over http", () => client.runPromise(work()));\n',
    'import { RuleTester } from "vite-plus/lint/plugins-dev";\nimport { it } from "vite-plus/test";\nRuleTester.it = (text, run) => { it(text, () => { run(); }); };\n',
    'import { createLinter } from "textlint";\nimport { it } from "vite-plus/test";\nit("lints prose", () => { createLinter({ descriptor }); });\n',
  ],
  invalid: [
    reported('test("pure math", () => { expect(1 + 1).toBe(2); });\n'),
    reported(
      'import { expect, test } from "vite-plus/test";\nimport { toJson } from "@r_masseater/node-repo/text";\ntest("vite-plus/test expect is not a witness", () => { expect(toJson({ a: 1 })).toBe("{\\"a\\":1}"); });\n',
    ),
    reported(
      'import { expect, test } from "vite-plus/test";\nimport { run } from "@r_masseater/workers-otel/workers-tracing/effect";\ntest("SUT import is not a witness", () => { expect(typeof run).toBe("function"); });\n',
    ),
    reported(
      'import { HttpClient, HttpClientResponse } from "effect/http";\nimport { it } from "@effect/vitest";\nit.effect("in-memory http fake is not a witness", () => HttpClient.make((req) => HttpClientResponse.fromWeb(req, new Response())));',
    ),
    reported(
      'import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";\nimport { it } from "@effect/vitest";\nit.effect("abstract RepositoryFiles tag is not a witness", () => RepositoryFiles.asEffect());\n',
    ),
    reported('it.effect("pure effect", () => { const value = 42; return value; });\n'),
    reported('it.live("pure live", () => { return "ok"; });\n'),
    reported('it.each([1, 2])("pure %d", (n) => { expect(n).toBeGreaterThan(0); });\n'),
    reported('test.each(["a"])("pure %s", (s) => { expect(s.length).toBe(1); });\n'),
    reported(
      'import { readFileSync } from "node:fs";\nconst unused = readFileSync;\ntest("never reaches witness", () => { expect(true).toBe(true); });\n',
    ),
  ],
});
