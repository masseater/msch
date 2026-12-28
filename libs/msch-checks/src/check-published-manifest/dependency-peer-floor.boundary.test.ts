import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkPublishedManifests } from "./published-manifests.ts";

/** @hime5 msch.dependency-peer-floor.test.rule */
const RULE = "dependency-peer-floor";

/** @hime5 msch.dependency-peer-floor.test.flags-newer-peer */
const flagsDependenciesThatNeedANewerPeer = Effect.gen(
  function* flagsDependenciesThatNeedANewerPeer() {
    const repositoryFiles = yield* RepositoryFiles;
    const root = yield* gitRepositoryWith({
      "package.json": '{ "name": "root", "private": true }\n',
      "libs/cli/package.json": `{
  "name": "@r_masseater/cli",
  "publishConfig": {},
  "dependencies": {
    "@effect/platform-node": "4.1.7",
    "@r_masseater/utils": "workspace:*",
    "plain": "1.0.0"
  },
  "peerDependencies": { "effect": "^4.1.0" }
}
`,
      "libs/cli/node_modules/@effect/platform-node/package.json":
        '{ "name": "@effect/platform-node", "version": "4.1.7", "peerDependencies": { "effect": "^4.1.7" } }\n',
      "libs/cli/node_modules/@r_masseater/utils/package.json":
        '{ "name": "@r_masseater/utils", "version": "0.1.9", "peerDependencies": { "effect": "^4.1.0" } }\n',
      "libs/cli/node_modules/plain/package.json": '{ "name": "plain", "version": "1.0.0" }\n',
    });
    const problems = yield* checkPublishedManifests(root);

    expect(
      pipe(
        sortProblems(problems),
        Arr.filter((problem) => problem.rule === RULE),
        Arr.map(
          (problem) =>
            `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.message}`,
        ),
      ),
    ).toStrictEqual([
      'libs/cli/package.json:5 lists "@effect/platform-node" in dependencies, and it needs effect@^4.1.7 while this package accepts effect@^4.1.0. A consumer on an older effect gets a newer "@effect/platform-node" nested under this package, where the packages that import it cannot reach it. Move "@effect/platform-node" to peerDependencies with the range this package gives effect and keep it in devDependencies.',
    ]);
  },
);

/** @hime5 msch.dependency-peer-floor.test.passes-matching */
const passesDependenciesWhosePeersMatch = Effect.gen(function* passesDependenciesWhosePeersMatch() {
  const root = yield* gitRepositoryWith({
    "package.json": '{ "name": "root", "private": true }\n',
    "libs/cli/package.json": `{
  "name": "@r_masseater/cli",
  "publishConfig": {},
  "dependencies": { "@r_masseater/utils": "workspace:*", "missing": "1.0.0" },
  "devDependencies": { "@effect/platform-node": "4.1.7" },
  "peerDependencies": { "@effect/platform-node": "^4.1.0", "effect": "^4.1.0" }
}
`,
    "libs/cli/node_modules/@r_masseater/utils/package.json":
      '{ "name": "@r_masseater/utils", "version": "0.1.9", "peerDependencies": { "effect": "^4.1.0" } }\n',
  });
  const problems = yield* checkPublishedManifests(root);

  expect(
    pipe(
      problems,
      Arr.filter((problem) => problem.rule === RULE),
    ),
  ).toStrictEqual([]);
});

/** @hime5 msch.dependency-peer-floor.test.skips-protocol-peers */
const skipsPeersGivenAsWorkspaceOrCatalogReferences = Effect.gen(
  function* skipsPeersGivenAsWorkspaceOrCatalogReferences() {
    const root = yield* gitRepositoryWith({
      "package.json": '{ "name": "root", "private": true }\n',
      "libs/cli/package.json": `{
  "name": "@r_masseater/cli",
  "publishConfig": {},
  "dependencies": { "@r_masseater/utils": "workspace:*" },
  "peerDependencies": { "@effect/platform-node": "catalog:", "effect": "workspace:*" }
}
`,
      "libs/cli/node_modules/@r_masseater/utils/package.json":
        '{ "name": "@r_masseater/utils", "version": "0.1.9", "peerDependencies": { "@effect/platform-node": "^4.1.7", "effect": "^4.1.0" } }\n',
    });
    const problems = yield* checkPublishedManifests(root);

    expect(
      pipe(
        problems,
        Arr.filter((problem) => problem.rule === RULE),
      ),
    ).toStrictEqual([]);
  },
);

/** @hime5 msch.dependency-peer-floor.test.flags-transitive */
const flagsPeersOfPeersThatNeedANewerPeer = Effect.gen(
  function* flagsPeersOfPeersThatNeedANewerPeer() {
    const repositoryFiles = yield* RepositoryFiles;
    const root = yield* gitRepositoryWith({
      "package.json": '{ "name": "root", "private": true }\n',
      "libs/preset/package.json": `{
  "name": "@r_masseater/preset",
  "publishConfig": {},
  "peerDependencies": { "@r_masseater/morphemes": ">=0.8.0", "effect": "^4.1.0" }
}
`,
      "libs/preset/node_modules/@r_masseater/morphemes/package.json":
        '{ "name": "@r_masseater/morphemes", "version": "0.8.1", "peerDependencies": { "@effect/platform-node": "^4.1.0", "effect": "^4.1.0" } }\n',
      "libs/preset/node_modules/@r_masseater/morphemes/node_modules/@effect/platform-node/package.json":
        '{ "name": "@effect/platform-node", "version": "4.1.7", "peerDependencies": { "effect": "^4.1.7" } }\n',
    });
    const problems = yield* checkPublishedManifests(root);

    expect(
      pipe(
        sortProblems(problems),
        Arr.filter((problem) => problem.rule === RULE),
        Arr.map(
          (problem) =>
            `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.message}`,
        ),
      ),
    ).toStrictEqual([
      'libs/preset/package.json:4 lists "@r_masseater/morphemes", which needs the peer "@effect/platform-node", and "@effect/platform-node" needs effect@^4.1.7 while this package accepts effect@^4.1.0. npm installs the newest "@effect/platform-node" for a consumer on an older effect and fails to resolve the tree. Add "@effect/platform-node" to peerDependencies with the range this package gives effect and keep it in devDependencies.',
    ]);
  },
);

layer(fixtureLayer)("dependencies accept the peers this package accepts", (it) => {
  it.effect(
    "flags a dependency that needs a newer version of a shared peer",
    () => flagsDependenciesThatNeedANewerPeer,
  );

  it.effect(
    "flags a peer of a listed package that needs a newer version of a shared peer",
    () => flagsPeersOfPeersThatNeedANewerPeer,
  );

  it.effect(
    "passes dependencies whose peers accept the same floor",
    () => passesDependenciesWhosePeersMatch,
  );

  it.effect(
    "skips peers given as workspace or catalog references instead of throwing",
    () => skipsPeersGivenAsWorkspaceOrCatalogReferences,
  );
});
