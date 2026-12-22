import { RUNTIME_SECTIONS } from "@r_masseater/glossary";
import type { optionalPeerNames } from "@r_masseater/kestrion";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Option, Record as Rec, String as Str, pipe } from "effect";

import type { PublishedFile } from "#/package/index.ts";
import { problemAtIndex } from "#/text-position.ts";

type PackageJson = Parameters<typeof optionalPeerNames>[0];
type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.platform-node-dependency.rule */
const RULE: RuleName = "platform-node-dependency";

/** @hime5 msch.platform-node-dependency.banned */
const PLATFORM_NODE = "@effect/platform-node";

/** @hime5 msch.platform-node-dependency.replacement */
const PLATFORM_NODE_SHARED = "@effect/platform-node-shared";

/** @hime5 msch.platform-node-dependency.start */
const START = 0;

const hasPlatformNode =
  (manifest: PackageJson) =>
  (section: (typeof RUNTIME_SECTIONS)[number]): boolean =>
    pipe(
      Option.fromUndefinedOr(manifest[section]),
      Option.exists((entries) => Rec.has(entries, PLATFORM_NODE)),
    );

/** @internal */
export const indexInSection = (
  source: string,
  section: (typeof RUNTIME_SECTIONS)[number],
  name: string,
): number => {
  const sectionOffset = Option.getOrElse(Str.indexOf(`"${section}"`)(source), () => START);
  const rest = Str.slice(sectionOffset)(source);
  return sectionOffset + Option.getOrElse(Str.indexOf(`"${name}"`)(rest), () => START);
};

const messageFor = (section: (typeof RUNTIME_SECTIONS)[number]): string =>
  `lists "${PLATFORM_NODE}" in ${section}. "${PLATFORM_NODE}" pulls in undici and requires redis as a peer (~70 MB). Replace it with "${PLATFORM_NODE_SHARED}" in ${section} and keep "${PLATFORM_NODE}" only in devDependencies if tests need it.`;

/** @internal */
export const platformNodeDependencyProblems = (found: PublishedFile): readonly Problem[] =>
  pipe(
    RUNTIME_SECTIONS,
    Arr.filter(hasPlatformNode(found.manifest)),
    Arr.map((section) =>
      problemAtIndex(RULE)(found.entry.file, found.source)(
        indexInSection(found.source, section, PLATFORM_NODE),
        messageFor(section),
      ),
    ),
  );
