import { PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import { isToolVersions, listedFiles, scanText } from "@r_masseater/msch-workspace/scanned-files";
import { baseName } from "@r_masseater/quinvaro";
import { problemAtPosition } from "@r_masseater/repo-kit/problem";
import type { describeFinding } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { DockerfileParser } from "dockerfile-ast";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { manifestProblems, problemAt } from "./engines-problems.ts";
import { MINIMUM, RULE, SUPPORTED, isOld, pinnedMajor } from "./node-minimum.ts";
import { ACTION_FILES, isYamlPath, misePins, setupPins, toolVersionsPins } from "./version-pins.ts";
import type { Pin } from "./version-pins.ts";

type Listed = Parameters<typeof scanText>[0][number];

type Problem = Parameters<typeof describeFinding>[0];

/** @hime5 msch.node-version.first-column */
const FIRST_COLUMN = 1;

/** @hime5 msch.node-version.version-files */
const VERSION_FILES = new Set([".node-version", ".nvmrc"]);

/** @hime5 msch.node-version.tool-versions-file */
const TOOL_VERSIONS_FILE = ".tool-versions";

/** @hime5 msch.node-version.tag-separator */
const TAG_SEPARATOR = "-";

/** @hime5 msch.node-version.line-break */
const LINE_BREAK = "\n";

/** @hime5 msch.node-version.start */
const START = 0;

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
  (Str.startsWith(".github/")(name) && isYamlPath(name)) || ACTION_FILES.has(baseName(name));

const oldNodeFrom = (
  instruction: ReturnType<ReturnType<typeof DockerfileParser.parse>["getFROMs"]>[number],
): boolean => {
  const imageName = instruction.getImageName();
  const imageTag = instruction.getImageTag();
  if (imageName === null || imageTag === null || baseName(imageName) !== "node") {
    return false;
  }
  return pipe(
    Str.split(TAG_SEPARATOR)(imageTag),
    Arr.head,
    Option.flatMap(pinnedMajor),
    Option.exists(isOld),
  );
};

const dockerfileProblems = (entry: Listed, source: string): readonly Problem[] => {
  const dockerfile = DockerfileParser.parse(source);
  return pipe(
    dockerfile.getFROMs(),
    Arr.filter(oldNodeFrom),
    Arr.map((instruction) => {
      const { start } = instruction.getRange();
      return problemAtPosition(RULE)(
        entry.file,
        { line: start.line + FIRST_COLUMN, column: FIRST_COLUMN },
        `${SUPPORTED} \`${Str.trim(instruction.getTextContent())}\` pins an older one. Raise it to ${String(MINIMUM)} or later.`,
      );
    }),
  );
};

const pinnedProblems =
  (pins: readonly Pin[]) =>
  (entry: Listed): readonly Problem[] =>
    pipe(
      pins,
      Arr.filter(({ version }) => Option.exists(pinnedMajor(version), isOld)),
      Arr.map(({ line, column, text }) =>
        problemAtPosition(RULE)(
          entry.file,
          { line, column },
          `${SUPPORTED} \`${text}\` pins an older one. Raise it to ${String(MINIMUM)} or later.`,
        ),
      ),
    );

const firstVersionLine = (
  source: string,
): Option.Option<{ readonly line: string; readonly index: number }> => {
  let offset = START;
  for (const line of Str.split(LINE_BREAK)(source)) {
    const trimmed = Str.trim(line);
    if (Str.isNonEmpty(trimmed) && !Str.startsWith("#")(trimmed)) {
      return Option.some({ line: trimmed, index: offset });
    }
    offset += line.length + LINE_BREAK.length;
  }
  return Option.none();
};

const versionFileProblems = (entry: Listed, source: string): readonly Problem[] =>
  pipe(
    firstVersionLine(source),
    Option.flatMap(({ line, index }) =>
      pipe(
        pinnedMajor(line),
        Option.filter(isOld),
        Option.map((major) => ({ major, index })),
      ),
    ),
    Option.map(({ major, index }) =>
      problemAt(
        { entry, source, index },
        `${SUPPORTED} This file pins ${String(major)}. Raise it to ${String(MINIMUM)} or later.`,
      ),
    ),
    Option.toArray,
  );

const stepProblems = (entry: Listed, source: string): readonly Problem[] =>
  pinnedProblems(setupPins(source))(entry);

const toolProblems = (entry: Listed, source: string): readonly Problem[] => {
  if (baseName(entry.name) === TOOL_VERSIONS_FILE) {
    return pinnedProblems(toolVersionsPins(source))(entry);
  }
  return pinnedProblems(misePins(source))(entry);
};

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
    return toolProblems(entry, source);
  }
  return stepProblems(entry, source);
};

const isVersionSource = (entry: Listed): boolean =>
  isVersionFile(entry.name) ||
  isDockerfile(entry.name) ||
  isStepFile(entry.name) ||
  isToolVersions(entry);

/** @internal */
export const checkNodeVersion = Effect.fn(function* checkNodeVersion(root: string) {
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
