import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { noBoundaryInOracleTest } from "./no-boundary-in-oracle-test.ts";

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

/** @hime5 msch.test.oracle-rules.no-boundary-in-oracle-test.tester */
const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

/** @hime5 msch.test.oracle-rules.no-boundary-in-oracle-test.one-error */
const ONE_ERROR = 1;

const reported = (code: string): { readonly code: string; readonly errors: number } => ({
  code,
  errors: ONE_ERROR,
});

tester.run("no-boundary-in-oracle-test", noBoundaryInOracleTest, {
  valid: [
    'import { oracleProperty } from "@tanstack/oracles";\nimport { HttpClient, HttpClientResponse } from "effect/http";\noracleProperty({ driver: (x, observe) => { const client = HttpClient.make((req) => HttpClientResponse.fromWeb(req, new Response("ok"))); observe("r", client); } });\n',
    'import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";\nimport { fileURLToPath } from "node:url";\nconst key = RepositoryFiles.key;\nconst local = fileURLToPath("file:///tmp/a");\n',
    'import type { WorkerProps } from "@alchemy.run/cloudflare/Workers/Worker";\nimport { type Plugin } from "vite-plus";\ntype Pair = readonly [WorkerProps, Plugin];\n',
    'const Worker = (name: string): string => name;\noracleProperty({ driver: (x, observe) => { observe("w", Worker(x)); } });\n',
    'oracleProperty({ driver: (fetch, observe) => { observe("r", fetch("x")); } });\n',
  ],
  invalid: [
    reported('import { readFileSync } from "node:fs";\n'),
    reported('import "cloudflare:test";\n'),
    reported('import { createLinter } from "textlint";\n'),
    reported('import { Stack } from "alchemy";\n'),
    reported(
      'import { nodeRepositoryFiles } from "@r_masseater/repo-kit/node-repository-files";\n',
    ),
    reported('import { fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";\n'),
    reported(
      'import { FetchHttpClient } from "effect/http";\noracleProperty({ driver: () => FetchHttpClient.layer });\n',
    ),
    reported(
      'import { ChildProcess } from "effect/process";\noracleProperty({ driver: () => ChildProcess.make("git", ["status"]) });\n',
    ),
    reported('oracleProperty({ driver: async () => { await fetch("https://example.com"); } });\n'),
    reported(
      'oracleProperty({ driver: async () => { await globalThis.fetch("https://example.com"); } });\n',
    ),
    reported(
      'oracleProperty({ driver: async () => { await SELF.fetch("https://example.com"); } });\n',
    ),
    reported('oracleProperty({ driver: async () => { await import("node:child_process"); } });\n'),
    reported('oracleProperty({ driver: () => require("miniflare") });\n'),
  ],
});
