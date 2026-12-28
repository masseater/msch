import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkPublishedManifests } from "./published-manifests.ts";

/** @hime5 msch.platform-node-dependency.test.rule */
const RULE = "platform-node-dependency";

/** @hime5 msch.platform-node-dependency.test.fixtures */
const FIXTURES: Readonly<Record<string, string>> = {
  "package.json": '{ "name": "root", "private": true }\n',
  "libs/in-deps/package.json": `{
  "name": "@r_masseater/in-deps",
  "publishConfig": {},
  "dependencies": {
    "@effect/platform-node": "^4.1.0"
  }
}
`,
  "libs/in-peers/package.json": `{
  "name": "@r_masseater/in-peers",
  "publishConfig": {},
  "devDependencies": {
    "@effect/platform-node": "catalog:"
  },
  "peerDependencies": {
    "@effect/platform-node": "^4.1.0",
    "effect": "^4.1.0"
  }
}
`,
  "libs/optional-peer/package.json": `{
  "name": "@r_masseater/optional-peer",
  "publishConfig": {},
  "peerDependencies": {
    "@effect/platform-node": ">=4.1.5"
  },
  "peerDependenciesMeta": {
    "@effect/platform-node": { "optional": true }
  }
}
`,
  "libs/shared/package.json": `{
  "name": "@r_masseater/shared",
  "publishConfig": {},
  "devDependencies": {
    "@effect/platform-node": "catalog:",
    "@effect/platform-node-shared": "catalog:"
  },
  "peerDependencies": {
    "@effect/platform-node-shared": "^4.1.0",
    "effect": "^4.1.0"
  }
}
`,
  "libs/nested-and-alias/package.json": `{
  "name": "@r_masseater/nested-and-alias",
  "publishConfig": {},
  "msch": {
    "peerDependencies": {
      "@effect/platform-node": "ignored"
    }
  },
  "dependencies": {
    "alias": "npm:@effect/platform-node@^4.1.0"
  },
  "devDependencies": {
    "@effect/platform-node": "catalog:"
  },
  "peerDependencies": {
    "@effect/platform-node": "^4.1.0",
    "effect": "^4.1.0"
  }
}
`,
  "libs/internal/package.json": `{
  "name": "@r_masseater/internal",
  "private": true,
  "dependencies": {
    "@effect/platform-node": "^4.1.0"
  }
}
`,
};

/** @hime5 msch.platform-node-dependency.test.flags-runtime-sections */
const flagsPlatformNodeInPublishedRuntimeSections = Effect.gen(
  function* flagsPlatformNodeInPublishedRuntimeSections() {
    const repositoryFiles = yield* RepositoryFiles;
    const root = yield* gitRepositoryWith(FIXTURES);
    const problems = yield* checkPublishedManifests(root);
    const flagged = pipe(
      sortProblems(problems),
      Arr.filter((problem) => problem.rule === RULE),
    );

    expect(
      pipe(
        flagged,
        Arr.map(
          (problem) =>
            `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.rule}`,
        ),
      ),
    ).toStrictEqual([
      "libs/in-deps/package.json:5 platform-node-dependency",
      "libs/in-peers/package.json:8 platform-node-dependency",
      "libs/nested-and-alias/package.json:16 platform-node-dependency",
      "libs/optional-peer/package.json:5 platform-node-dependency",
    ]);
    expect(
      pipe(
        flagged,
        Arr.every((problem) => Str.includes("@effect/platform-node-shared")(problem.message)),
      ),
    ).toBe(true);
  },
);

layer(fixtureLayer)("published packages do not depend on @effect/platform-node", (it) => {
  it.effect(
    "flags @effect/platform-node in dependencies and peerDependencies while allowing devDependencies and @effect/platform-node-shared",
    () => flagsPlatformNodeInPublishedRuntimeSections,
  );
});
