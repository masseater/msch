import { PACKAGE_JSON_FILE } from "@r_masseater/node-repo/kestrion";
import type { PackageJson } from "@r_masseater/node-repo/kestrion";
import { decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import { baseName } from "@r_masseater/quinvaro/path";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { DockerfileParser } from "dockerfile-ast";
import { Array as Arr, Effect, Option, Predicate, String as Str, pipe } from "effect";
import semver from "semver";

import { isToolVersions, listedFiles, scanText } from "#/scanned-files.ts";
import type { Listed } from "#/scanned-files.ts";
import { problemAtIndex } from "#/text-position.ts";

/** @hime5 msch.node-version.rule */
const RULE: RuleName = "node-version";

/** @hime5 msch.node-version.minimum */
const MINIMUM = 26;

/** @hime5 msch.node-version.supported */
const SUPPORTED = `Node.js ${String(MINIMUM)} or later is the only supported runtime.`;

/** @hime5 msch.node-version.version-files */
const VERSION_FILES = new Set([".node-version", ".nvmrc"]);

/** @hime5 msch.node-version.action-files */
const ACTION_FILES = new Set(["action.yml", "action.yaml"]);

/** @hime5 msch.node-version.pinned-version */
const PINNED_VERSION = /^\s*v?(?<major>\d+)/u;

/** @hime5 msch.node-version.setup-input */
const SETUP_INPUT = /\bnode-version:[ \t]*["']?v?(?<major>\d+)/gu;

/** @hime5 msch.node-version.tool-version */
const TOOL_VERSION =
  /^[ \t]*["']?(?:node|nodejs)["']?[ \t]*(?:=[ \t]*["']?|[ \t]+)v?(?<major>\d+)/gmu;

/** @hime5 msch.node-version.alternative */
const ALTERNATIVE = "||";

/** @hime5 msch.node-version.engines-key */
const ENGINES_KEY = '"engines"';

/** @hime5 msch.node-version.start */
const START = 0;

/** @hime5 msch.node-version.one */
const ONE = 1;

/** @hime5 msch.node-version.excluded */
const EXCLUDED: readonly string[] = [
  ":(exclude,attr:linguist-vendored)",
  ":(exclude,attr:linguist-generated)",
];

const isManifest = (name: string): boolean => baseName(name) === PACKAGE_JSON_FILE;

const isVersionFile = (name: string): boolean => VERSION_FILES.has(baseName(name));

const isDockerfile = (name: string): boolean => {
  const base = baseName(name);
  return Str.startsWith("Dockerfile")(base) || Str.startsWith("Containerfile")(base);
};

const isStepFile = (name: string): boolean =>
  (Str.startsWith(".github/")(name) &&
    (Str.endsWith(".yml")(name) || Str.endsWith(".yaml")(name))) ||
  ACTION_FILES.has(baseName(name));

const majorOf = (found: RegExpMatchArray | null): Option.Option<number> => {
  if (found === null || Predicate.isUndefined(found.groups)) {
    return Option.none();
  }
  return pipe(Option.fromUndefinedOr(found.groups["major"]), Option.map(Number));
};

const isOld = (major: number): boolean => major < MINIMUM;

const floorOf = (alternative: string): Option.Option<number> => {
  const trimmed = Str.trim(alternative);
  const minimum = semver.minVersion(trimmed);
  return pipe(
    Option.fromNullishOr(minimum),
    Option.map((version) => version.major),
  );
};

const floorIsOld = (alternative: string): boolean =>
  pipe(floorOf(alternative), Option.match({ onNone: () => true, onSome: isOld }));

const admitsOld = (range: string): boolean =>
  pipe(Str.split(range, ALTERNATIVE), Arr.some(floorIsOld));

/** @hime5 msch.node-version.found */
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

const lineStartOffset = (source: string, targetLine: number): number => {
  const lines = Str.split("\n")(source);
  let offset = START;
  for (let line = START; line < targetLine && line < lines.length; line += ONE) {
    const width = pipe(
      Arr.get(lines, line),
      Option.map((text) => text.length),
      Option.getOrElse(() => START),
    );
    offset += width + ONE;
  }
  return offset;
};

const oldNodeFrom = (
  instruction: ReturnType<ReturnType<typeof DockerfileParser.parse>["getFROMs"]>[number],
): boolean => {
  const imageName = instruction.getImageName();
  const imageTag = instruction.getImageTag();
  if (imageName === null || imageTag === null || baseName(imageName) !== "node") {
    return false;
  }
  return Option.exists(majorOf(PINNED_VERSION.exec(imageTag)), isOld);
};

const dockerfileProblems = (entry: Listed, source: string): readonly Problem[] => {
  const dockerfile = DockerfileParser.parse(source);
  return pipe(
    dockerfile.getFROMs(),
    Arr.filter(oldNodeFrom),
    Arr.map((instruction) => {
      const range = instruction.getRange();
      const index = lineStartOffset(source, range.start.line);
      return problemAt(
        { entry, source, index },
        `${SUPPORTED} \`${Str.trim(instruction.getTextContent())}\` pins an older one. Raise it to ${String(MINIMUM)} or later.`,
      );
    }),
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
  if (isManifest(entry.name)) {
    return manifestProblems(entry, source);
  }
  if (isVersionFile(entry.name)) {
    return versionFileProblems(entry, source);
  }
  if (isDockerfile(entry.name)) {
    return dockerfileProblems(entry, source);
  }
  if (isToolVersions(entry)) {
    return pinnedProblems(TOOL_VERSION)(entry, source);
  }
  return pinnedProblems(SETUP_INPUT)(entry, source);
};

const isVersionSource = (entry: Listed): boolean =>
  isVersionFile(entry.name) ||
  isDockerfile(entry.name) ||
  isStepFile(entry.name) ||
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
