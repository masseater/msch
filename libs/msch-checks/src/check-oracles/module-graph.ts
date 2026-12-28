import { childrenOf } from "@r_masseater/msch-workspace/workspace";
import { toPosix } from "@r_masseater/quinvaro";
import { Array as Arr, Option, Predicate, String as Str, pipe } from "effect";
import { dirname, extname, normalize } from "pathe";

import { TS_EXTENSIONS, isAstNode, stringField } from "./oracle-workspaces.ts";
import type { AstNode } from "./oracle-workspaces.ts";

/** @hime5 msch.module-graph.start */
const START = 0;

/** @hime5 msch.module-graph.first */
const FIRST = 0;

/** @hime5 msch.module-graph.candidate-extensions */
const CANDIDATE_EXTENSIONS: readonly string[] = [
  ...TS_EXTENSIONS,
  ...pipe(
    TS_EXTENSIONS,
    Arr.map((ext) => `/index${ext}`),
  ),
];

const isJsExtension = (ext: string): boolean =>
  ext === ".js" || ext === ".mjs" || ext === ".cjs" || ext === ".jsx";

/** @hime5 msch.module-graph.subpath-prefix */
const SUBPATH_PREFIX = "#/";

/** @hime5 msch.module-graph.dot-slash */
const DOT_SLASH = "./";

/** @hime5 msch.module-graph.parent-slash */
const PARENT_SLASH = "../";

/** @hime5 msch.module-graph.import-node-types */
const IMPORT_NODE_TYPES = new Set([
  "ImportDeclaration",
  "ExportNamedDeclaration",
  "ExportAllDeclaration",
  "ImportExpression",
]);

/** @hime5 msch.module-graph.resolve-request */
export interface ResolveRequest {
  readonly fromFile: string;
  readonly specifier: string;
  readonly subpathImports: readonly (readonly [string, string])[];
  readonly productionSet: ReadonlySet<string>;
}

const literalString = (node: unknown): Option.Option<string> => {
  if (isAstNode(node) && node["type"] === "Literal") {
    return stringField(node, "value");
  }
  return Option.none();
};

const requireSpecifier = (node: AstNode): Option.Option<string> => {
  const { callee, arguments: args } = node;
  if (
    !isAstNode(callee) ||
    callee["type"] !== "Identifier" ||
    callee["name"] !== "require" ||
    !Arr.isArray(args)
  ) {
    return Option.none();
  }
  return pipe(Arr.get(args, FIRST), Option.flatMap(literalString));
};

const ownSpecifierOf = (node: AstNode): Option.Option<string> => {
  const kind = stringField(node, "type");
  if (Option.isNone(kind)) {
    return Option.none();
  }
  if (IMPORT_NODE_TYPES.has(kind.value)) {
    const { source } = node;
    return literalString(source);
  }
  if (kind.value === "CallExpression") {
    return requireSpecifier(node);
  }
  return Option.none();
};

export const collectImportSpecifiers = (node: unknown): readonly string[] => {
  if (Arr.isArray(node)) {
    return pipe(node, Arr.flatMap(collectImportSpecifiers));
  }
  if (!isAstNode(node)) {
    return [];
  }
  const own = Option.toArray(ownSpecifierOf(node));
  return [...own, ...pipe(childrenOf(node), Arr.flatMap(collectImportSpecifiers))];
};

export const matchProductionFile = (
  candidate: string,
  productionSet: ReadonlySet<string>,
): Option.Option<string> => {
  const normalized = toPosix(normalize(candidate));
  if (productionSet.has(normalized)) {
    return Option.some(normalized);
  }
  const ext = extname(normalized);
  if (isJsExtension(ext)) {
    const stem = Str.slice(START, normalized.length - ext.length)(normalized);
    const tsMatch = pipe(
      TS_EXTENSIONS,
      Arr.findFirst((tsExt) => productionSet.has(`${stem}${tsExt}`)),
      Option.map((tsExt) => `${stem}${tsExt}`),
    );
    if (Option.isSome(tsMatch)) {
      return tsMatch;
    }
  }
  return pipe(
    CANDIDATE_EXTENSIONS,
    Arr.findFirst((suffix) => productionSet.has(`${normalized}${suffix}`)),
    Option.map((suffix) => `${normalized}${suffix}`),
  );
};

export const resolveSpecifier = ({
  fromFile,
  specifier,
  subpathImports,
  productionSet,
}: ResolveRequest): Option.Option<string> => {
  if (Str.startsWith(DOT_SLASH)(specifier) || Str.startsWith(PARENT_SLASH)(specifier)) {
    return matchProductionFile(`${dirname(fromFile)}/${specifier}`, productionSet);
  }
  if (!Str.startsWith(SUBPATH_PREFIX)(specifier)) {
    return Option.none();
  }
  return pipe(
    subpathImports,
    Arr.map(([keyPrefix, targetPrefix]) => {
      if (!Str.startsWith(keyPrefix)(specifier)) {
        return Option.none<string>();
      }
      const rest = Str.slice(keyPrefix.length)(specifier);
      return matchProductionFile(`${targetPrefix}${rest}`, productionSet);
    }),
    Arr.getSomes,
    Arr.head,
  );
};

const enqueueUnvisited = (
  neighbors: readonly string[],
  visited: ReadonlySet<string>,
  queue: readonly string[],
): readonly string[] => {
  const fresh = pipe(
    neighbors,
    Arr.filter((next) => !visited.has(next)),
  );
  return [...queue, ...fresh];
};

export const computeReachable = (
  entries: readonly string[],
  graph: ReadonlyMap<string, readonly string[]>,
): ReadonlySet<string> => {
  const visited = new Set<string>();
  let queue: readonly string[] = [...entries];
  while (queue.length > START) {
    const [current, ...rest] = queue;
    queue = rest;
    if (Predicate.isString(current) && !visited.has(current)) {
      visited.add(current);
      queue = enqueueUnvisited(graph.get(current) ?? [], visited, queue);
    }
  }
  return visited;
};
