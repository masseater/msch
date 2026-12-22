import type { describeFinding } from "@r_masseater/repo-kit/problem";
import { Effect } from "effect";

import type { PublishedFile } from "#/package/index.ts";

import { binStandaloneInstallProblems, standaloneConstraintsOf } from "./bin-standalone-install.ts";
import { dependencyPeerFloorProblems, installedPeersOf } from "./dependency-peer-floor.ts";
import { platformNodeDependencyProblems } from "./platform-node-dependency.ts";

type Problem = Parameters<typeof describeFinding>[0];

/** @internal */
export const installedChecksOf = Effect.fn(function* installedChecksOf(
  published: readonly PublishedFile[],
) {
  const installed = yield* installedPeersOf(published);
  const peerFloor = dependencyPeerFloorProblems(installed);
  const standaloneConstraints = yield* standaloneConstraintsOf(published);
  const binStandaloneInstall = binStandaloneInstallProblems(standaloneConstraints);
  return (found: PublishedFile): readonly Problem[] => [
    ...peerFloor(found),
    ...binStandaloneInstall(found),
    ...platformNodeDependencyProblems(found),
  ];
});
