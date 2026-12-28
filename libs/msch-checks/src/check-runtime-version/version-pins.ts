import { YAML_EXTENSIONS } from "@r_masseater/msch-vocabulary";
import { launchesIn } from "@r_masseater/msch-workspace/shell-launches";
import { positionOf } from "@r_masseater/msch-workspace/text-position";
import { readTomlProgram, tomlEntries } from "@r_masseater/msch-workspace/toml-entries";
import { baseName } from "@r_masseater/quinvaro";
import { DockerfileParser } from "dockerfile-ast";
import { Array as Arr, Option, Predicate, String as Str, pipe } from "effect";
import type { AST } from "toml-eslint-parser";
import { isAlias, isPair, isScalar, isSeq, parseAllDocuments } from "yaml";

import { collectYaml, yamlResolver } from "#/yaml-tree/index.ts";
import type { YamlResolver } from "#/yaml-tree/index.ts";

export { isContainerfileName as isDockerfile } from "@r_masseater/msch-workspace/scanned-files";

export const isYamlPath = (name: string): boolean =>
  pipe(
    YAML_EXTENSIONS,
    Arr.some((extension) => Str.endsWith(extension)(name)),
  );

/** @hime5 msch.node-version.action-files */
export const ACTION_FILES = new Set(
  pipe(
    YAML_EXTENSIONS,
    Arr.map((extension) => `action${extension}`),
  ),
);

type TomlEntry = ReturnType<typeof tomlEntries>[number];

/** @hime5 msch.version-pins.pin */
export interface Pin {
  readonly line: number;
  readonly column: number;
  readonly text: string;
  readonly version: string;
}

/** @hime5 msch.version-pins.setup-input */
const SETUP_INPUT = "node-version";

/** @hime5 msch.version-pins.node-tools */
const NODE_TOOLS: readonly string[] = ["node", "nodejs"];

/** @hime5 msch.version-pins.tools-table */
const TOOLS_TABLE = "tools";

/** @hime5 msch.version-pins.version-key */
const VERSION_KEY = "version";

/** @hime5 msch.version-pins.tag-separator */
const TAG_SEPARATOR = "-";

/** @hime5 msch.version-pins.line-break */
const LINE_BREAK = "\n";

/** @hime5 msch.version-pins.tool-path-length */
const TOOL_PATH_LENGTH = 2;

/** @hime5 msch.version-pins.tool-version-path-length */
const TOOL_VERSION_PATH_LENGTH = 3;

/** @hime5 msch.version-pins.first */
const FIRST = 0;

/** @hime5 msch.version-pins.second */
const SECOND = 1;

/** @hime5 msch.version-pins.third */
const THIRD = 2;

/** @hime5 msch.version-pins.first-column */
const FIRST_COLUMN = 1;

const dockerfilePinOf = (
  instruction: ReturnType<ReturnType<typeof DockerfileParser.parse>["getFROMs"]>[number],
): Option.Option<Pin> => {
  const imageName = instruction.getImageName();
  const imageTag = instruction.getImageTag();
  if (imageName === null || imageTag === null || baseName(imageName) !== "node") {
    return Option.none();
  }
  return pipe(
    Str.split(TAG_SEPARATOR)(imageTag),
    Arr.head,
    Option.map((version): Pin => ({
      line: instruction.getRange().start.line + SECOND,
      column: FIRST_COLUMN,
      text: Str.trim(instruction.getTextContent()),
      version,
    })),
  );
};

export const dockerfilePins = (source: string): readonly Pin[] =>
  pipe(DockerfileParser.parse(source).getFROMs(), Arr.map(dockerfilePinOf), Arr.getSomes);

const scalarVersion = (value: unknown): Option.Option<string> => {
  if (isScalar(value) && (Predicate.isString(value.value) || Predicate.isNumber(value.value))) {
    return Option.some(String(value.value));
  }
  return Option.none();
};

const scalarRange = (node: unknown): Option.Option<readonly [number, number, number]> =>
  pipe(
    Option.liftPredicate(node, isScalar),
    Option.flatMap(({ range }) => Option.fromNullishOr(range)),
  );

const aliasRange = (node: unknown): Option.Option<readonly [number, number, number]> =>
  pipe(
    Option.liftPredicate(node, isAlias),
    Option.flatMap(({ range }) => Option.fromNullishOr(range)),
  );

const rawOrResolvedEnd = (
  rawNode: unknown,
  resolved: unknown,
  from: number,
): Option.Option<number> => {
  const rawRange = Option.orElse(scalarRange(rawNode), () => aliasRange(rawNode));
  if (Option.isSome(rawRange)) {
    const [, rawTo] = rawRange.value;
    if (rawTo >= from) {
      return Option.some(rawTo);
    }
  }
  return Option.map(scalarRange(resolved), ([, to]) => to);
};

const pinFromNode = (
  resolve: YamlResolver,
  source: string,
  target: { readonly from: number; readonly rawNode: unknown },
): Option.Option<Pin> =>
  Option.gen(function* nodePin() {
    const resolved = resolve(target.rawNode);
    const version = yield* scalarVersion(resolved);
    const to = yield* rawOrResolvedEnd(target.rawNode, resolved, target.from);
    return {
      ...positionOf(source)(target.from),
      text: Str.slice(target.from, to)(source),
      version,
    };
  });

const setupKeyStart = (resolve: YamlResolver, pair: unknown): Option.Option<number> => {
  if (!isPair(pair)) {
    return Option.none();
  }
  const resolvedKey = resolve(pair.key);
  if (!isScalar(resolvedKey) || resolvedKey.value !== SETUP_INPUT) {
    return Option.none();
  }
  return pipe(
    Option.orElse(scalarRange(pair.key), () => scalarRange(resolvedKey)),
    Option.map(([from]) => from),
  );
};

const setupPinsOf =
  (resolve: YamlResolver, source: string) =>
  (pair: { readonly key: unknown; readonly value: unknown }): readonly Pin[] =>
    Option.match(setupKeyStart(resolve, pair), {
      onNone: (): readonly Pin[] => [],
      onSome: (from) => {
        const resolvedValue = resolve(pair.value);
        if (isSeq(resolvedValue)) {
          return pipe(
            resolvedValue.items,
            Arr.flatMap((item) =>
              Option.toArray(pinFromNode(resolve, source, { from, rawNode: item })),
            ),
          );
        }
        return Option.toArray(pinFromNode(resolve, source, { from, rawNode: pair.value }));
      },
    });

const samePin = (left: Pin, right: Pin): boolean =>
  left.line === right.line &&
  left.column === right.column &&
  left.text === right.text &&
  left.version === right.version;

export const setupPins = (source: string): readonly Pin[] =>
  pipe(
    Arr.fromIterable(parseAllDocuments(source, { merge: true })),
    Arr.flatMap((document) => {
      const resolve = yamlResolver(document);
      return collectYaml<Pin>(resolve, document.contents, (pair, recurse) => [
        ...setupPinsOf(resolve, source)(pair),
        ...recurse(pair.value),
      ]);
    }),
    Arr.dedupeWith(samePin),
  );

const toolVersionsPin = (line: string, index: number): readonly Pin[] =>
  pipe(
    launchesIn(Str.trimEnd(line)),
    Arr.head,
    Option.flatMap(({ words }) =>
      Arr.head(words).pipe(
        Option.filter((tool) => Arr.contains(NODE_TOOLS, tool)),
        Option.map((tool) => ({ tool, versions: Arr.drop(words, SECOND) })),
      ),
    ),
    Option.map(({ tool, versions }) =>
      pipe(
        versions,
        Arr.map((version): Pin => ({
          line: index + SECOND,
          column: FIRST_COLUMN,
          text: `${tool} ${version}`,
          version,
        })),
      ),
    ),
    Option.getOrElse((): readonly Pin[] => []),
  );

export const toolVersionsPins = (source: string): readonly Pin[] =>
  pipe(Str.split(LINE_BREAK)(source), Arr.flatMap(toolVersionsPin));

const pinAtPair = (source: string, pair: AST.TOMLKeyValue, version: string): Pin => ({
  line: pair.loc.start.line,
  column: pair.loc.start.column + SECOND,
  text: Str.slice(...pair.range)(source),
  version,
});

const pinsInContent =
  (source: string, fallbackPair: AST.TOMLKeyValue) =>
  (node: AST.TOMLContentNode): readonly Pin[] => {
    if (
      node.type === "TOMLValue" &&
      (node.kind === "string" || node.kind === "integer" || node.kind === "float")
    ) {
      return [pinAtPair(source, fallbackPair, String(node.value))];
    }
    if (node.type === "TOMLArray") {
      return pipe(node.elements, Arr.flatMap(pinsInContent(source, fallbackPair)));
    }
    return [];
  };

const isToolsTableNode = (path: readonly string[]): boolean =>
  Option.exists(Arr.get(path, FIRST), (table) => table === TOOLS_TABLE) &&
  Option.exists(Arr.get(path, SECOND), (tool) => Arr.contains(NODE_TOOLS, tool));

const isDirectNodeTool = ({ path }: TomlEntry): boolean =>
  path.length === TOOL_PATH_LENGTH && isToolsTableNode(path);

const isNodeToolVersion = ({ path }: TomlEntry): boolean =>
  path.length === TOOL_VERSION_PATH_LENGTH &&
  isToolsTableNode(path) &&
  Option.exists(Arr.get(path, THIRD), (key) => key === VERSION_KEY);

const misePinsIn = (source: string, entries: readonly TomlEntry[]): readonly Pin[] =>
  pipe(
    entries,
    Arr.filter((entry) => isDirectNodeTool(entry) || isNodeToolVersion(entry)),
    Arr.flatMap(({ pair }) => pinsInContent(source, pair)(pair.value)),
  );

export const misePins = (source: string): readonly Pin[] =>
  pipe(
    readTomlProgram(source),
    Option.map(tomlEntries),
    Option.map((entries) => misePinsIn(source, entries)),
    Option.getOrElse((): readonly Pin[] => []),
  );
