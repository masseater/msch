import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkUnmetPeers } from "./index.ts";

/** @hime5 msch.unmet-peers.test.locked */
interface Locked {
  readonly requirer: string;
  readonly peer: string;
  readonly found: string;
}

const lockfileWith = ({ requirer, peer, found }: Locked): string => `lockfileVersion: '9.0'

importers:

  .: {}

  apps/web:
    dependencies:
      '${requirer}':
        specifier: 1.0.0
        version: 1.0.0(${peer}@${found})
      '${peer}':
        specifier: ${found}
        version: ${found}

packages:

  '${requirer}@1.0.0':
    resolution: {integrity: sha512-AAAA}
    peerDependencies:
      '${peer}': '>=1.0.0-rc.23 <1.0.0-rc.24'

  '${peer}@${found}':
    resolution: {integrity: sha512-BBBB}

snapshots:

  '${requirer}@1.0.0(${peer}@${found})':
    dependencies:
      '${peer}': ${found}

  '${peer}@${found}': {}
`;

const manifestWith = ({ requirer, peer, found }: Locked): string => `{
  "name": "web",
  "private": true,
  "dependencies": {
    "${requirer}": "1.0.0",
    "${peer}": "${found}"
  }
}
`;

const reported = Effect.fnUntraced(function* reported(locked: Locked) {
  const files = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({
    "package.json": '{ "name": "root", "private": true }\n',
    "pnpm-workspace.yaml": "packages:\n  - apps/*\n",
    "pnpm-lock.yaml": lockfileWith(locked),
    "apps/web/package.json": manifestWith(locked),
  });
  const problems = yield* checkUnmetPeers(root);
  return pipe(
    problems,
    Arr.map(
      (problem) =>
        `${files.relative(root, problem.file)}:${String(problem.line)} ${problem.rule} ${problem.message}`,
    ),
  );
});

layer(fixtureLayer)("the installed versions meet the peers of own packages", (it) => {
  it.effect("flags a version outside the range that an own package needs", () =>
    Effect.gen(function* flagsOutsideVersion() {
      const found = yield* reported({
        requirer: "@r_masseater/plover",
        peer: "cloud",
        found: "1.0.0-rc.24",
      });

      expect(found).toStrictEqual([
        "apps/web/package.json:6 unmet-peer @r_masseater/plover@1.0.0 needs cloud@>=1.0.0-rc.23 <1.0.0-rc.24, while pnpm-lock.yaml holds cloud@1.0.0-rc.24. pnpm only warns about it, and @r_masseater/plover breaks when it calls what that version changed. Use a version in the range, remove the pin of cloud if this repository does not import it, or raise @r_masseater/plover to a release that accepts the version.",
      ]);
    }),
  );

  it.effect("passes a version in the range", () =>
    Effect.gen(function* passesInRange() {
      const found = yield* reported({
        requirer: "@r_masseater/plover",
        peer: "cloud",
        found: "1.0.0-rc.23",
      });

      expect(found).toStrictEqual([]);
    }),
  );
});

layer(fixtureLayer)("mismatches that msch leaves alone", (it) => {
  it.effect("passes a mismatch between packages of others", () =>
    Effect.gen(function* passesUpstream() {
      const found = yield* reported({
        requirer: "@upstream/kit",
        peer: "cloud",
        found: "1.0.0-rc.24",
      });

      expect(found).toStrictEqual([]);
    }),
  );

  it.effect("passes a mismatch between own packages, which a release wave raises", () =>
    Effect.gen(function* passesOwnPeers() {
      const found = yield* reported({
        requirer: "@r_masseater/plover",
        peer: "@r_masseater/cloud",
        found: "1.0.0-rc.24",
      });

      expect(found).toStrictEqual([]);
    }),
  );
});
