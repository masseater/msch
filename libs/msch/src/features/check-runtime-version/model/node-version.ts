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

/** @hime5 msch.node-version.rule Rule name findings about an outdated Node.js runtime are reported under. */
const RULE: RuleName = "node-version";

/** @hime5 msch.node-version.minimum Oldest Node.js major version that repositories may target. */
const MINIMUM = 26;

/** @hime5 msch.node-version.supported Sentence that opens every finding, stating which Node.js versions are supported. */
const SUPPORTED = `Node.js ${String(MINIMUM)} or later is the only supported runtime.`;

/** @hime5 msch.node-version.manifest Matches package.json files, whose engines.node range is checked. */
const MANIFEST = /(?:^|\/)package\.json$/u;

/** @hime5 msch.node-version.version-file Matches .node-version and .nvmrc files, which pin the Node.js version of a directory. */
const VERSION_FILE = /(?:^|\/)(?:\.node-version|\.nvmrc)$/u;

/** @hime5 msch.node-version.dockerfile Matches Dockerfiles and Containerfiles, whose node base image is checked. */
const DOCKERFILE = /(?:^|\/)(?:Dockerfile|Containerfile)[^/]*$/u;

/** @hime5 msch.node-version.step-file Matches GitHub workflows and composite actions, whose setup-node input is checked. */
const STEP_FILE = /^\.github\/.*\.ya?ml$|(?:^|\/)action\.ya?ml$/u;

/** @hime5 msch.node-version.pinned-version Reads the major version written at the start of a .node-version or .nvmrc file. */
const PINNED_VERSION = /^\s*v?(?<major>\d+)/u;

/** @hime5 msch.node-version.base-image Finds FROM lines in a Dockerfile that build on a node image, capturing its major version. */
const BASE_IMAGE = /^FROM[ \t]+(?:--\S+[ \t]+)*(?:[\w.-]+(?::\d+)?\/)*node:(?<major>\d+)/gimu;

/** @hime5 msch.node-version.setup-input Finds node-version inputs in workflow steps, capturing their major version. */
const SETUP_INPUT = /\bnode-version:[ \t]*["']?v?(?<major>\d+)/gu;

/** @hime5 msch.node-version.tool-version Finds node or nodejs entries in a .tool-versions or mise file, capturing their major version. */
const TOOL_VERSION =
  /^[ \t]*["']?(?:node|nodejs)["']?[ \t]*(?:=[ \t]*["']?|[ \t]+)v?(?<major>\d+)/gmu;

/** @hime5 msch.node-version.range-floor Reads the lowest major version one alternative of a semver range admits. */
const RANGE_FLOOR = /^(?:>=|\^|~|=)?[ \t]*v?(?<major>\d+)/u;

/** @hime5 msch.node-version.alternative Separator between alternatives of a semver range, each of which must exclude old runtimes. */
const ALTERNATIVE = "||";

/** @hime5 msch.node-version.engines-key Key text searched in package.json so a range finding points at the engines field. */
const ENGINES_KEY = '"engines"';

/** @hime5 msch.node-version.start Offset of a file's beginning, where findings without a better position are placed. */
const START = 0;

/** @hime5 msch.node-version.excluded Git pathspecs that leave vendored and generated package.json files out of the check. */
const EXCLUDED: readonly string[] = [
  ":(exclude,attr:linguist-vendored)",
  ":(exclude,attr:linguist-generated)",
];

const majorOf = (found: RegExpMatchArray | null): Option.Option<number> =>
  pipe(groupOf("major")(found), Option.map(Number));

const isOld = (major: number): boolean => major < MINIMUM;

const floorOf = (alternative: string): Option.Option<number> =>
  majorOf(RANGE_FLOOR.exec(Str.trim(alternative)));

const floorIsOld = (alternative: string): boolean =>
  pipe(floorOf(alternative), Option.match({ onNone: () => true, onSome: isOld }));

const admitsOld = (range: string): boolean =>
  pipe(Str.split(range, ALTERNATIVE), Arr.some(floorIsOld));

interface Found {
  readonly entry: Listed;
  readonly source: string;
  readonly index: number;
}

const problemAt = ({ entry, source, index }: Found, message: string): Problem =>
  problemAtIndex(RULE)(entry.file, source)(index, message);

const offsetOf = (source: string, text: string): number =>
  pipe(
    Str.indexOf(text)(source),
    Option.getOrElse(() => START),
  );

const unstatedProblem = (entry: Listed, source: string): Problem =>
  problemAt(
    { entry, source, index: START },
    `${SUPPORTED} This package is published without engines.node, so its users cannot tell. Set engines.node to ">=${String(MINIMUM)}".`,
  );

const rangeProblem =
  (entry: Listed, source: string) =>
  (range: string): Problem =>
    problemAt(
      { entry, source, index: offsetOf(source, ENGINES_KEY) },
      `${SUPPORTED} engines.node is "${range}", which admits an older one. Set it to ">=${String(MINIMUM)}".`,
    );

const isPublished = (manifest: PackageJson): boolean =>
  manifest.private !== true && Predicate.isNotUndefined(manifest.publishConfig);

const rangeOf = (manifest: PackageJson): Option.Option<string> =>
  pipe(
    Option.fromUndefinedOr(manifest.engines),
    Option.flatMap(({ node }) => Option.fromUndefinedOr(node)),
  );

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

const isVersionSource = (entry: Listed): boolean =>
  VERSION_FILE.test(entry.name) ||
  DOCKERFILE.test(entry.name) ||
  STEP_FILE.test(entry.name) ||
  isToolVersions(entry);

/** @internal */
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
