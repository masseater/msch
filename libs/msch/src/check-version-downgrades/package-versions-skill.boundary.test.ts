import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { changedRepositoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, ConfigProvider, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkPackageVersions } from "./package-versions.ts";

const manifest = (version: string): string =>
  `{\n  "name": "@acme/kit",\n  "version": "${version}",\n  "type": "module"\n}\n`;

/** @hime5 msch.test.package-versions-skill.base */
const BASE = ConfigProvider.fromUnknown({ VPA_BASE: "HEAD" });

const findingsAfter = Effect.fn("findingsAfter")(function* findingsAfter(
  before: string,
  after: string,
) {
  const files = yield* RepositoryFiles;
  const root = yield* changedRepositoryWith(
    { "libs/kit/package.json": manifest(before), "libs/kit/src/index.ts": "export const a = 1;\n" },
    { "libs/kit/package.json": manifest(after), "libs/kit/src/index.ts": "export const a = 2;\n" },
  );
  const problems = yield* checkPackageVersions(root).pipe(
    Effect.provideService(ConfigProvider.ConfigProvider, BASE),
  );
  return pipe(
    problems,
    Arr.map(({ file, rule }) => `${files.relative(root, file)} ${rule}`),
  );
});

/** @hime5 msch.test.package-versions-skill.keeps-released-version */
const keepsReleasedVersion = Effect.gen(function* keepsReleasedVersion() {
  const kept = yield* findingsAfter("0.4.0", "0.4.0");
  const raised = yield* findingsAfter("0.4.0", "0.5.0");

  expect(kept).toStrictEqual([]);
  expect(raised).toStrictEqual(["libs/kit/package.json hand-set-version"]);
});

/** @hime5 msch.test.package-versions-skill.sets-first-version */
const setsFirstVersion = Effect.gen(function* setsFirstVersion() {
  const first = yield* findingsAfter("0.0.0", "0.1.0");

  expect(first).toStrictEqual([]);
});

layer(fixtureLayer)("skill task: release-msch-workspace", (it) => {
  it.effect("keeps a released version and flags one raised by hand", () => keepsReleasedVersion);

  it.effect("lets the first version replace 0.0.0 by hand", () => setsFirstVersion);
});
