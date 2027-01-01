import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkIgnoredSources } from "./ignored-sources.ts";

/** @hime5 msch.test.ignored-sources.flags-ignored-sources */
const flagsIgnoredSources = Effect.gen(function* flagsIgnoredSources() {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({
    ".gitignore": "/target/\nbuild/\n*.log\n.vitest/\n",
    "apps/web/src/build/entry.ts": "export const entry = 1;\n",
    "apps/web/src/app/main.ts": "export const main = 1;\n",
    "apps/web/build/out.js": "",
    "target/CACHEDIR.TAG": "Signature: 8a477f597d28d172789f06886806bc55\n",
    "target/debug/build/whisper-rs-sys/out/whisper.cpp/src/whisper.cpp": "",
    "apps/web/node_modules/pkg/src/debug.log": "",
    "apps/web/.vitest/attachments/src/app/main.test.ts/diff.png": "",
  });
  const problems = yield* checkIgnoredSources(root);

  expect(
    pipe(
      problems,
      Arr.map((problem) => `${repositoryFiles.relative(root, problem.file)} ${problem.rule}`),
    ),
  ).toStrictEqual(["apps/web/src/build/entry.ts ignored-sources"]);
});

layer(fixtureLayer)("ignored sources", (it) => {
  it.effect("flags files under src that .gitignore hides", () => flagsIgnoredSources);
});
