import type { scanPublishedManifests } from "@r_masseater/msch-workspace/package";
import { isOwnPackage, packageRoutes } from "@r_masseater/msch-workspace/package-routes";
import { problemAtIndex } from "@r_masseater/msch-workspace/text-position";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, pipe } from "effect";

import { lockedPeerIssues } from "#/peer-issues/index.ts";
import type { PeerIssues } from "#/peer-issues/index.ts";

import { requiredPeersOf } from "./installed-manifests.ts";
import { quotedNameIndex } from "./private-dependency.ts";

type PublishedFile = Parameters<Parameters<typeof scanPublishedManifests>[1]>[0];

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];
type Mismatch = PeerIssues[string]["bad"][string][number];

/** @hime5 msch.own-peer-version.rule */
const RULE: RuleName = "own-peer-version";

/** @hime5 msch.own-peer-version.unmet */
interface Unmet {
  readonly peer: string;
  readonly shipped: string;
  readonly mismatch: Mismatch;
}

const shippedNames = ({ manifest }: PublishedFile): readonly string[] => [
  ...pipe(
    Option.fromUndefinedOr(manifest.dependencies),
    Option.map(Rec.keys),
    Option.getOrElse((): readonly string[] => []),
  ),
  ...Rec.keys(requiredPeersOf(manifest)),
];

const unmetIn = (issues: PeerIssues[string]): readonly Unmet[] =>
  pipe(
    Rec.toEntries(issues.bad),
    Arr.flatMap(([peer, mismatches]) =>
      pipe(
        mismatches,
        Arr.flatMap((mismatch) =>
          pipe(
            Arr.head(mismatch.parents),
            Option.map(({ name }): Unmet => ({ peer, shipped: name, mismatch })),
            Option.toArray,
          ),
        ),
      ),
    ),
  );

const messageFor = ({ peer, shipped, mismatch }: Unmet): string => {
  const path = pipe(
    mismatch.parents,
    Arr.map(({ name, version }) => `${name}@${version}`),
    Arr.join(" > "),
  );
  return `ships "${shipped}", and ${path} needs ${peer}@${mismatch.wantedRange} while pnpm-lock.yaml holds ${peer}@${mismatch.foundVersion}. npm warns or fails on that peer when a consumer installs this package. Raise the packages of this scope together, to versions that accept each other; while their release is still under way, wait for the rest of it.`;
};

/** @internal */
export const ownPeerVersionsOf = Effect.fn(function* ownPeerVersionsOf(
  root: string,
  published: readonly PublishedFile[],
) {
  const files = yield* RepositoryFiles;
  const routes = yield* packageRoutes(root);
  const directoryOf = ({ entry }: PublishedFile): string => files.dirname(entry.file);
  const directories = pipe(published, Arr.map(directoryOf));
  const issues = yield* lockedPeerIssues(root, directories);
  return (found: PublishedFile): readonly Problem[] => {
    const importer = files.relative(root, directoryOf(found));
    const shipped = shippedNames(found);
    return pipe(
      Rec.get(issues, importer),
      Option.map(unmetIn),
      Option.getOrElse((): readonly Unmet[] => []),
      Arr.filter(
        (unmet) => isOwnPackage(routes)(unmet.peer) && Arr.contains(shipped, unmet.shipped),
      ),
      Arr.map((unmet) =>
        problemAtIndex(RULE)(found.entry.file, found.source)(
          quotedNameIndex(found.source)(unmet.shipped),
          messageFor(unmet),
        ),
      ),
    );
  };
});
