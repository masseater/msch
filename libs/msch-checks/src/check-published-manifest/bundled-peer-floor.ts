import { NODE_MODULES_DIRECTORY } from "@r_masseater/glossary";
import type { scanPublishedManifests } from "@r_masseater/msch-workspace/package";
import type { describeFinding } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, pipe } from "effect";

import { importedNames } from "#/bundled-imports/index.ts";

import {
  mismatchesOf,
  namesOf,
  peerFloorProblems,
  requirementsFrom,
} from "./dependency-peer-floor.ts";
import type { Mismatch } from "./dependency-peer-floor.ts";
import { requiredPeersOf, resolveInstalled, siblingsMapOf } from "./installed-manifests.ts";

type PublishedFile = Parameters<Parameters<typeof scanPublishedManifests>[1]>[0];

type Problem = Parameters<typeof describeFinding>[0];

const messageFor = ({ listed, peer, needs, accepts }: Mismatch): string =>
  `lists "${listed}" in devDependencies and packs it into dist, and it needs ${peer}@${needs} while this package accepts ${peer}@${accepts}. A consumer on an older ${peer} runs the packed code on a version it does not support. Raise the lower bound of ${peer} in peerDependencies to one that ${needs} accepts.`;

const newerNeedsOf = Effect.fn(function* newerNeedsOf(
  { entry, manifest }: PublishedFile,
  siblings: ReturnType<typeof siblingsMapOf>,
) {
  const files = yield* RepositoryFiles;
  const directory = files.dirname(entry.file);
  const installedApart = [...namesOf(manifest.dependencies), ...namesOf(manifest.peerDependencies)];
  const packable = pipe(namesOf(manifest.devDependencies), Arr.difference(installedApart));
  const needs = yield* Effect.forEach(
    packable,
    (name) =>
      resolveInstalled(name, [files.join(directory, NODE_MODULES_DIRECTORY, name)], siblings).pipe(
        Effect.map((found) =>
          requirementsFrom(
            pipe(
              found,
              Option.map(({ manifest: held }) => held),
            ),
            name,
            Option.none(),
          ),
        ),
      ),
    { concurrency: 4 },
  );
  const newerThanAccepted = mismatchesOf(requiredPeersOf(manifest));
  return pipe(needs, Arr.flatten, Arr.flatMap(newerThanAccepted));
});

/** @hime5 msch.bundled-peer-floor.repository */
interface Repository {
  readonly root: string;
  readonly listed: readonly string[];
  readonly siblings: ReturnType<typeof siblingsMapOf>;
}

const bundledIn = Effect.fn(function* bundledIn(
  { root, listed, siblings }: Repository,
  found: PublishedFile,
) {
  const files = yield* RepositoryFiles;
  const newer = yield* newerNeedsOf(found, siblings);
  const packed = yield* importedNames(
    { root, listed, directory: files.relative(root, files.dirname(found.entry.file)) },
    pipe(
      newer,
      Arr.map(({ listed: name }) => name),
      Arr.dedupe,
    ),
  );
  return [
    found.entry.file,
    pipe(
      newer,
      Arr.filter(({ listed: name }) => Arr.contains(packed, name)),
    ),
  ] as const;
});

/** @internal */
export const bundledPeerFloorOf = Effect.fn(function* bundledPeerFloorOf(
  root: string,
  published: readonly PublishedFile[],
) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const siblings = siblingsMapOf(published);
  const entries = yield* Effect.forEach(
    published,
    (found) => bundledIn({ root, listed, siblings }, found),
    { concurrency: 4 },
  );
  const mismatches = Rec.fromEntries(entries);
  return (found: PublishedFile): readonly Problem[] =>
    peerFloorProblems(
      found,
      Option.getOrElse(Rec.get(mismatches, found.entry.file), (): readonly Mismatch[] => []),
      messageFor,
    );
});
