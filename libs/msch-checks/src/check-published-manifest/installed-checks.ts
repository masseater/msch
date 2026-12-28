import type { scanPublishedManifests } from "@r_masseater/msch-workspace/package";
import type { describeFinding } from "@r_masseater/repo-kit/problem";
import { Effect } from "effect";

import { binStandaloneInstallProblems, standaloneConstraintsOf } from "./bin-standalone-install.ts";
import { bundledPeerFloorOf } from "./bundled-peer-floor.ts";
import { dependencyPeerFloorProblems, installedPeersOf } from "./dependency-peer-floor.ts";
import { platformNodeDependencyProblems } from "./platform-node-dependency.ts";

type PublishedFile = Parameters<Parameters<typeof scanPublishedManifests>[1]>[0];

type Problem = Parameters<typeof describeFinding>[0];

/** @internal */
export const installedChecksOf = Effect.fn(function* installedChecksOf(
  root: string,
  published: readonly PublishedFile[],
) {
  const installed = yield* installedPeersOf(published);
  const peerFloor = dependencyPeerFloorProblems(installed);
  const bundledPeerFloor = yield* bundledPeerFloorOf(root, published);
  const standaloneConstraints = yield* standaloneConstraintsOf(published);
  const binStandaloneInstall = binStandaloneInstallProblems(standaloneConstraints);
  return (found: PublishedFile): readonly Problem[] => [
    ...peerFloor(found),
    ...bundledPeerFloor(found),
    ...binStandaloneInstall(found),
    ...platformNodeDependencyProblems(found),
  ];
});
