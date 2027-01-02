import { CONCRETE_BOUNDARY_GLOBALS, FILE_READ_EXACT_MODULES } from "@r_masseater/msch-vocabulary";
import {
  isConcreteBoundaryMemberChain,
  isNonFileConcreteBoundaryModule,
} from "@r_masseater/msch-workspace/concrete-boundaries";
import { childrenOf } from "@r_masseater/msch-workspace/workspace";
import { toPosix } from "@r_masseater/quinvaro";
import { Array as Arr, Option, String as Str, pipe } from "effect";
import { normalize } from "pathe";

import { isAstNode, stringField } from "./oracle-workspaces.ts";
import type { AstNode } from "./oracle-workspaces.ts";

/** @hime5 msch.boundary-witness.non-file-witness-identifiers */
const NON_FILE_WITNESS_IDENTIFIERS = new Set([
  ...CONCRETE_BOUNDARY_GLOBALS,
  "ChildProcess",
  "ChildProcessSpawner",
  "spawn",
  "spawnSync",
  "execFile",
  "execFileSync",
  "execSync",
  "createServer",
  "dlopen",
]);

/** @hime5 msch.boundary-witness.file-read-modules */
const FILE_READ_MODULES = new Set(FILE_READ_EXACT_MODULES);

/** @hime5 msch.boundary-witness.file-read-callees */
const FILE_READ_CALLEES = new Set([
  "readFile",
  "readFileSync",
  "readFileString",
  "readdir",
  "readdirSync",
  "walkDirectory",
  "readDirectory",
  "createReadStream",
]);

/** @hime5 msch.boundary-witness.path-callees */
const PATH_CALLEES = new Set(["join", "resolve"]);

/** @hime5 msch.boundary-witness.analysis */
export interface BoundaryAnalysis {
  readonly hasNonFileWitness: boolean;
  readonly hasFileRead: boolean;
  readonly candidatePaths: readonly string[];
}

/** @hime5 msch.boundary-witness.empty-analysis */
const EMPTY_ANALYSIS: BoundaryAnalysis = {
  hasNonFileWitness: false,
  hasFileRead: false,
  candidatePaths: [],
};

const calleeNameOf = (callee: unknown): Option.Option<string> => {
  if (!isAstNode(callee)) {
    return Option.none();
  }
  const kind = stringField(callee, "type");
  if (Option.isNone(kind)) {
    return Option.none();
  }
  if (kind.value === "Identifier") {
    return stringField(callee, "name");
  }
  if (kind.value === "MemberExpression") {
    return calleeNameOf(callee["property"]);
  }
  return Option.none();
};

const appendMemberProperty = (
  node: AstNode,
  readObject: (target: AstNode) => Option.Option<readonly string[]>,
): Option.Option<readonly string[]> => {
  const objectNode = node["object"];
  const propertyNode = node["property"];
  if (!isAstNode(objectNode) || !isAstNode(propertyNode) || node["computed"] === true) {
    return Option.none();
  }
  return Option.all([readObject(objectNode), stringField(propertyNode, "name")]).pipe(
    Option.map(([head, tail]): readonly string[] => [...head, tail]),
  );
};

const memberChainNames = (node: AstNode): Option.Option<readonly string[]> => {
  const kind = stringField(node, "type");
  if (Option.contains(kind, "Identifier")) {
    return Option.map(stringField(node, "name"), (name): readonly string[] => [name]);
  }
  if (Option.contains(kind, "MemberExpression")) {
    return appendMemberProperty(node, memberChainNames);
  }
  return Option.none();
};

const literalStringsIn = (node: unknown): readonly string[] => {
  if (!isAstNode(node)) {
    return [];
  }
  const kind = stringField(node, "type");
  if (Option.contains(kind, "Literal")) {
    return Option.toArray(stringField(node, "value"));
  }
  if (
    Option.contains(kind, "BinaryExpression") &&
    Option.contains(stringField(node, "operator"), "+")
  ) {
    return [...literalStringsIn(node["left"]), ...literalStringsIn(node["right"])];
  }
  return [];
};

const pathFromArgs = (args: readonly unknown[]): Option.Option<string> => {
  const parts = pipe(
    args,
    Arr.flatMap(literalStringsIn),
    Arr.filter((part) => Str.isNonEmpty(part) && !Str.startsWith("utf")(part)),
  );
  if (!Arr.isReadonlyArrayNonEmpty(parts)) {
    return Option.none();
  }
  const joined = Arr.join(parts, "/");
  return Option.some(toPosix(normalize(joined)));
};

const importAnalysisOf = (node: AstNode): BoundaryAnalysis => {
  if (Option.contains(stringField(node, "importKind"), "type")) {
    return EMPTY_ANALYSIS;
  }
  const { source } = node;
  if (!isAstNode(source) || source["type"] !== "Literal") {
    return EMPTY_ANALYSIS;
  }
  const specifier = stringField(source, "value");
  if (Option.isNone(specifier)) {
    return EMPTY_ANALYSIS;
  }
  return {
    hasNonFileWitness: isNonFileConcreteBoundaryModule(specifier.value),
    hasFileRead: FILE_READ_MODULES.has(specifier.value),
    candidatePaths: [],
  };
};

const callPathsOf = (isRelevant: boolean, args: readonly unknown[]): readonly string[] => {
  if (!isRelevant) {
    return [];
  }
  return Option.toArray(pathFromArgs(args));
};

const callAnalysisOf = (node: AstNode): BoundaryAnalysis => {
  const name = calleeNameOf(node["callee"]);
  const { arguments: args } = node;
  if (Option.isNone(name) || !Arr.isArray(args)) {
    return EMPTY_ANALYSIS;
  }
  const isFileRead = FILE_READ_CALLEES.has(name.value);
  const isPathCall = PATH_CALLEES.has(name.value);
  return {
    hasNonFileWitness: NON_FILE_WITNESS_IDENTIFIERS.has(name.value),
    hasFileRead: isFileRead,
    candidatePaths: callPathsOf(isFileRead || isPathCall, args),
  };
};

const identifierAnalysisOf = (node: AstNode): BoundaryAnalysis => {
  const name = stringField(node, "name");
  return {
    hasNonFileWitness: Option.isSome(name) && NON_FILE_WITNESS_IDENTIFIERS.has(name.value),
    hasFileRead: false,
    candidatePaths: [],
  };
};

const memberAnalysisOf = (node: AstNode): BoundaryAnalysis => ({
  hasNonFileWitness: Option.exists(memberChainNames(node), isConcreteBoundaryMemberChain),
  hasFileRead: false,
  candidatePaths: [],
});

/** @hime5 msch.boundary-witness.node-analyzers */
const NODE_ANALYZERS: Readonly<Record<string, (node: AstNode) => BoundaryAnalysis>> = {
  ImportDeclaration: importAnalysisOf,
  ImportExpression: importAnalysisOf,
  Identifier: identifierAnalysisOf,
  MemberExpression: memberAnalysisOf,
  CallExpression: callAnalysisOf,
  NewExpression: callAnalysisOf,
};

const nodeAnalysisOf = (node: AstNode): BoundaryAnalysis =>
  pipe(
    stringField(node, "type"),
    Option.flatMap((kind) => Option.fromNullishOr(NODE_ANALYZERS[kind])),
    Option.match({
      onNone: () => EMPTY_ANALYSIS,
      onSome: (analyze) => analyze(node),
    }),
  );

const mergeAnalyses = (items: readonly BoundaryAnalysis[]): BoundaryAnalysis => ({
  hasNonFileWitness: pipe(
    items,
    Arr.some((item) => item.hasNonFileWitness),
  ),
  hasFileRead: pipe(
    items,
    Arr.some((item) => item.hasFileRead),
  ),
  candidatePaths: pipe(
    items,
    Arr.flatMap((item) => item.candidatePaths),
    Arr.dedupe,
  ),
});

export const analyzeBoundaryAst = (node: unknown): BoundaryAnalysis => {
  if (Arr.isArray(node)) {
    return mergeAnalyses(pipe(node, Arr.map(analyzeBoundaryAst)));
  }
  if (!isAstNode(node)) {
    return EMPTY_ANALYSIS;
  }
  const own = nodeAnalysisOf(node);
  const children = pipe(childrenOf(node), Arr.map(analyzeBoundaryAst));
  return mergeAnalyses([own, ...children]);
};
