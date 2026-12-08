import { PACKAGE_JSON_FILE } from "@r_masseater/node-repo/kestrion";
import type { PackageJson } from "@r_masseater/node-repo/kestrion";
import { decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import { groupOf } from "@r_masseater/node-repo/text";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Predicate, String as Str, pipe } from "effect";

import { isToolVersions, listedFiles, scanText } from "#/shared/lib/scanned-files.ts";
import type { Listed } from "#/shared/lib/scanned-files.ts";
import { problemAtIndex } from "#/shared/lib/text-position.ts";

/**
 * Rule name findings about an outdated Node.js runtime are reported under.
 * @hime5 msch.node-version.rule
 */
const RULE: RuleName = "node-version";

/**
 * Oldest Node.js major version that repositories may target.
 * @hime5 msch.node-version.minimum
 */
const MINIMUM = 26;

/**
 * Sentence that opens every finding, stating which Node.js versions are supported.
 * @hime5 msch.node-version.supported
 */
const SUPPORTED = `Node.js ${String(MINIMUM)} or later is the only supported runtime.`;

/**
 * Matches package.json files, whose engines.node range is checked.
 * @hime5 msch.node-version.manifest
 */
const MANIFEST = /(?:^|\/)package\.json$/u;

/**
 * Matches .node-version and .nvmrc files, which pin the Node.js version of a directory.
 * @hime5 msch.node-version.version-file
 */
const VERSION_FILE = /(?:^|\/)(?:\.node-version|\.nvmrc)$/u;

/**
 * Matches Dockerfiles and Containerfiles, whose node base image is checked.
 * @hime5 msch.node-version.dockerfile
 */
const DOCKERFILE = /(?:^|\/)(?:Dockerfile|Containerfile)[^/]*$/u;

/**
 * Matches GitHub workflows and composite actions, whose setup-node input is checked.
 * @hime5 msch.node-version.step-file
 */
const STEP_FILE = /^\.github\/.*\.ya?ml$|(?:^|\/)action\.ya?ml$/u;

/**
 * Reads the major version written at the start of a .node-version or .nvmrc file.
 * @hime5 msch.node-version.pinned-version
 */
const PINNED_VERSION = /^\s*v?(?<major>\d+)/u;

/**
 * Finds FROM lines in a Dockerfile that build on a node image, capturing its major version.
 * @hime5 msch.node-version.base-image
 */
const BASE_IMAGE = /^FROM[ \t]+(?:--\S+[ \t]+)*(?:[\w.-]+(?::\d+)?\/)*node:(?<major>\d+)/gimu;

/**
 * Finds node-version inputs in workflow steps, capturing their major version.
 * @hime5 msch.node-version.setup-input
 */
const SETUP_INPUT = /\bnode-version:[ \t]*["']?v?(?<major>\d+)/gu;

/**
 * Finds node or nodejs entries in a .tool-versions or mise file, capturing their major version.
 * @hime5 msch.node-version.tool-version
 */
const TOOL_VERSION =
  /^[ \t]*["']?(?:node|nodejs)["']?[ \t]*(?:=[ \t]*["']?|[ \t]+)v?(?<major>\d+)/gmu;

/**
 * Reads the lowest major version one alternative of a semver range admits.
 * @hime5 msch.node-version.range-floor
 */
const RANGE_FLOOR = /^(?:>=|\^|~|=)?[ \t]*v?(?<major>\d+)/u;

/**
 * Separator between alternatives of a semver range, each of which must exclude old runtimes.
 * @hime5 msch.node-version.alternative
 */
const ALTERNATIVE = "||";

/**
 * Key text searched in package.json so a range finding points at the engines field.
 * @hime5 msch.node-version.engines-key
 */
const ENGINES_KEY = '"engines"';

/**
 * Offset of a file's beginning, where findings without a better position are placed.
 * @hime5 msch.node-version.start
 */
const START = 0;

/**
 * Git pathspecs that leave vendored and generated package.json files out of the check.
 * @hime5 msch.node-version.excluded
 */
const EXCLUDED: readonly string[] = [
  ":(exclude,attr:linguist-vendored)",
  ":(exclude,attr:linguist-generated)",
];

/** Reads the captured major version out of a match, if any. */
const majorOf = (found: RegExpMatchArray | null): Option.Option<number> =>
  pipe(groupOf("major")(found), Option.map(Number));

/** Tells whether a major version is below the supported minimum. */
const isOld = (major: number): boolean => major < MINIMUM;

/** Reads the lowest major version one alternative of a range admits. */
const floorOf = (alternative: string): Option.Option<number> =>
  majorOf(RANGE_FLOOR.exec(Str.trim(alternative)));

/**
 * Tells whether one alternative of a range admits an old runtime, counting an unreadable one as
 * admitting it.
 */
const floorIsOld = (alternative: string): boolean =>
  pipe(floorOf(alternative), Option.match({ onNone: () => true, onSome: isOld }));

/** Tells whether any alternative of an engines range lets an old runtime in. */
const admitsOld = (range: string): boolean =>
  pipe(Str.split(range, ALTERNATIVE), Arr.some(floorIsOld));

/** Where in a scanned file a finding belongs: the file, its text and the offset. */
interface Found {
  readonly entry: Listed;
  readonly source: string;
  readonly index: number;
}

/** Builds a node-version finding at an offset of a scanned file. */
const problemAt = ({ entry, source, index }: Found, message: string): Problem =>
  problemAtIndex(RULE)(entry.file, source)(index, message);

/** Finds where some text first occurs in a file, falling back to its beginning. */
const offsetOf = (source: string, text: string): number =>
  pipe(
    Str.indexOf(text)(source),
    Option.getOrElse(() => START),
  );

/**
 * Reports a published package that leaves engines.node unset, so its users cannot tell which
 * runtime it needs.
 */
const unstatedProblem = (entry: Listed, source: string): Problem =>
  problemAt(
    { entry, source, index: START },
    `${SUPPORTED} This package is published without engines.node, so its users cannot tell. Set engines.node to ">=${String(MINIMUM)}".`,
  );

/** Reports an engines.node range that admits a runtime older than the minimum. */
const rangeProblem =
  (entry: Listed, source: string) =>
  (range: string): Problem =>
    problemAt(
      { entry, source, index: offsetOf(source, ENGINES_KEY) },
      `${SUPPORTED} engines.node is "${range}", which admits an older one. Set it to ">=${String(MINIMUM)}".`,
    );

/** Tells whether a package goes to a registry, being not private and having publish settings. */
const isPublished = (manifest: PackageJson): boolean =>
  manifest.private !== true && Predicate.isNotUndefined(manifest.publishConfig);

/** Reads the engines.node range of a package manifest, if it states one. */
const rangeOf = (manifest: PackageJson): Option.Option<string> =>
  pipe(
    Option.fromUndefinedOr(manifest.engines),
    Option.flatMap(({ node }) => Option.fromUndefinedOr(node)),
  );

/** Checks a package.json for a missing or too permissive engines.node range. */
const manifestProblems = (entry: Listed, source: string): readonly Problem[] => {
  const manifest = decodePackageJson(source);
  if (Option.isNone(manifest)) {
    return [];
  }
  const range = rangeOf(manifest.value);
  if (Option.isNone(range) && isPublished(manifest.value)) {
    return [unstatedProblem(entry, source)];
  }
  return pipe(
    range,
    Option.filter(admitsOld),
    Option.map(rangeProblem(entry, source)),
    Option.toArray,
  );
};

/** Reports every place a pattern finds a Node.js major version below the minimum in a file. */
const pinnedProblems =
  (pattern: RegExp) =>
  (entry: Listed, source: string): readonly Problem[] =>
    pipe(
      Arr.fromIterable(Str.matchAll(pattern)(source)),
      Arr.filter((found) => Option.exists(majorOf(found), isOld)),
      Arr.map((found) =>
        problemAt(
          { entry, source, index: found.index ?? START },
          `${SUPPORTED} \`${Str.trim(found[START])}\` pins an older one. Raise it to ${String(MINIMUM)} or later.`,
        ),
      ),
    );

/** Reports a .node-version or .nvmrc file that pins an old Node.js. */
const versionFileProblems = (entry: Listed, source: string): readonly Problem[] =>
  pipe(
    majorOf(PINNED_VERSION.exec(source)),
    Option.filter(isOld),
    Option.map((major) =>
      problemAt(
        { entry, source, index: START },
        `${SUPPORTED} This file pins ${String(major)}. Raise it to ${String(MINIMUM)} or later.`,
      ),
    ),
    Option.toArray,
  );

/** Picks the way to read the Node.js version from a file by its kind, and reports old ones. */
const problemsIn = (entry: Listed, source: string): readonly Problem[] => {
  if (MANIFEST.test(entry.name)) {
    return manifestProblems(entry, source);
  }
  if (VERSION_FILE.test(entry.name)) {
    return versionFileProblems(entry, source);
  }
  if (DOCKERFILE.test(entry.name)) {
    return pinnedProblems(BASE_IMAGE)(entry, source);
  }
  if (isToolVersions(entry)) {
    return pinnedProblems(TOOL_VERSION)(entry, source);
  }
  return pinnedProblems(SETUP_INPUT)(entry, source);
};

/** Tells whether a listed file can pin a Node.js version outside package.json. */
const isVersionSource = (entry: Listed): boolean =>
  VERSION_FILE.test(entry.name) ||
  DOCKERFILE.test(entry.name) ||
  STEP_FILE.test(entry.name) ||
  isToolVersions(entry);

/**
 * Checks every place a repository pins or admits a Node.js version and reports those below the
 * supported minimum.
 * @internal
 */
export const checkNodeVersion = Effect.fn("checkNodeVersion")(function* checkNodeVersion(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const listed = yield* listedFiles(root);
  const manifests = yield* files.matchingFiles(root, [
    `:(glob)**/${PACKAGE_JSON_FILE}`,
    ...EXCLUDED,
  ]);
  const sources = [
    ...pipe(listed, Arr.filter(isVersionSource)),
    ...pipe(
      manifests,
      Arr.map((name): Listed => ({ name, file: files.join(root, name) })),
    ),
  ];
  return yield* scanText(sources, problemsIn);
});
