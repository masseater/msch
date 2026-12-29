import { RUNTIME_SECTIONS } from "@r_masseater/glossary";
import type { scanPublishedManifests } from "@r_masseater/msch-workspace/package";
import { entryOffsetIn } from "@r_masseater/msch-workspace/package";
import { problemAtIndex } from "@r_masseater/msch-workspace/text-position";
import type { optionalPeerNames } from "@r_masseater/pnpm-files";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Option, Record as Rec, pipe } from "effect";

type PublishedFile = Parameters<Parameters<typeof scanPublishedManifests>[1]>[0];

type PackageJson = Parameters<typeof optionalPeerNames>[0];
type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.platform-node-dependency.rule */
const RULE: RuleName = "platform-node-dependency";

/** @hime5 msch.platform-node-dependency.banned */
const PLATFORM_NODE = "@effect/platform-node";

/** @hime5 msch.platform-node-dependency.replacement */
const PLATFORM_NODE_SHARED = "@effect/platform-node-shared";

const hasPlatformNode =
  (manifest: PackageJson) =>
  (section: (typeof RUNTIME_SECTIONS)[number]): boolean =>
    pipe(
      Option.fromUndefinedOr(manifest[section]),
      Option.exists((entries) => Rec.has(entries, PLATFORM_NODE)),
    );

const messageFor = (section: (typeof RUNTIME_SECTIONS)[number]): string =>
  `lists "${PLATFORM_NODE}" in ${section}. "${PLATFORM_NODE}" pulls in undici and requires redis as a peer (~70 MB). Replace it with "${PLATFORM_NODE_SHARED}" in ${section} and keep "${PLATFORM_NODE}" only in devDependencies if tests need it.`;

/** @internal */
export const platformNodeDependencyProblems = (found: PublishedFile): readonly Problem[] =>
  pipe(
    RUNTIME_SECTIONS,
    Arr.filter(hasPlatformNode(found.manifest)),
    Arr.map((section) =>
      problemAtIndex(RULE)(found.entry.file, found.source)(
        entryOffsetIn(found.source, Option.some(section))(PLATFORM_NODE),
        messageFor(section),
      ),
    ),
  );
