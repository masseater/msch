import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Layer, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkLegacyWeb } from "./legacy-web.ts";

/**
 * Header of a function returning a reversed array, shared by the legacy and modern fixtures.
 * @hime5 msch.test.legacy-web.reversed-header
 */
const REVERSED = "export const reversed = (items: readonly number[]): number[] =>";

/** Runs the legacy web check on a fixture repository and lists its findings as text. */
const findingsFor = Effect.fn("findingsFor")(function* findingsFor(
  files: Readonly<Record<string, string>>,
) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({
    "package.json": '{ "name": "repo", "private": true }',
    ...files,
  });
  const problems = yield* checkLegacyWeb(root);
  return pipe(
    sortProblems(problems),
    Arr.map(
      (problem) =>
        `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.rule} ${problem.message}`,
    ),
  );
});

/**
 * Copying and reversing an array in TypeScript is reported with the modern toReversed replacement.
 * @hime5 msch.test.legacy-web.flags-legacy-script
 */
const flagsLegacyScript = Effect.gen(function* flagsLegacyScript() {
  const findings = yield* findingsFor({
    "src/order.ts": `${REVERSED}\n  items.slice().reverse();\n`,
  });

  expect(findings).toStrictEqual([
    expect.stringMatching(
      /^src\/order\.ts:2 legacy-web js\/copying-array-methods: Use items\.toReversed\(\) .*modern-web-guidance retrieve js/u,
    ),
  ]);
});

/**
 * Legacy array copying inside an inline HTML script is reported at its line.
 * @hime5 msch.test.legacy-web.flags-legacy-inline-script
 */
const flagsLegacyInlineScript = Effect.gen(function* flagsLegacyInlineScript() {
  const findings = yield* findingsFor({
    "public/page.html":
      "<!doctype html>\n<script>\n  const out = [1, 2].slice().reverse();\n</script>\n",
  });

  expect(findings).toStrictEqual([
    expect.stringMatching(/^public\/page\.html:3 legacy-web js\/copying-array-methods: /u),
  ]);
});

/**
 * Code already using toReversed gets no findings.
 * @hime5 msch.test.legacy-web.passes-modern-code
 */
const passesModernCode = Effect.gen(function* passesModernCode() {
  const findings = yield* findingsFor({
    "src/order.ts": `${REVERSED}\n  items.toReversed();\n`,
  });

  expect(findings).toStrictEqual([]);
});

layer(Layer.merge(fixtureLayer, nodeServicesLayer))("legacy web patterns", (it) => {
  it.effect("flags legacy patterns in scripts", () => flagsLegacyScript);

  it.effect("flags legacy patterns in inline HTML scripts", () => flagsLegacyInlineScript);

  it.effect("passes modern code", () => passesModernCode);
});
