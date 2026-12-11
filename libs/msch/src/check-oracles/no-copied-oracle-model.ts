import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { problemAtIndex } from "#/text-position.ts";

import { astSimilarity } from "./ast-similarity.ts";
import { collectDeclaredFunctions, collectOracleCalls } from "./oracle-ast.ts";
import type { OracleCall } from "./oracle-ast.ts";
import { isOracleTestFile, parseProgram } from "./oracle-workspaces.ts";
import type { AstNode, OracleWorkspace } from "./oracle-workspaces.ts";

/** @hime5 msch.no-copied-oracle-model.rule */
const RULE: RuleName = "no-copied-oracle-model";

/** @hime5 msch.no-copied-oracle-model.min-branches */
const MIN_BRANCHES = 3;

/** @hime5 msch.no-copied-oracle-model.similarity-threshold */
const SIMILARITY_THRESHOLD = 0.7;

/** @hime5 msch.no-copied-oracle-model.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.no-copied-oracle-model.start */
const START = 0;

/** @hime5 msch.no-copied-oracle-model.hash-length */
const HASH_LENGTH = 1;

/** @hime5 msch.no-copied-oracle-model.precision */
const PRECISION = 2;

/** @hime5 msch.no-copied-oracle-model.empty-problems */
const EMPTY_PROBLEMS: readonly Problem[] = [];

/** @hime5 msch.no-copied-oracle-model.empty-functions */
const EMPTY_FUNCTIONS: ReadonlyMap<string, AstNode> = new Map<string, AstNode>();

/** @hime5 msch.no-copied-oracle-model.owned-target */
interface OwnedTarget {
  readonly prodPath: string;
  readonly symbol: string;
}

/** @hime5 msch.no-copied-oracle-model.test-file-context */
interface TestFileContext {
  readonly absTestFile: string;
  readonly testSource: string;
  readonly prodByPath: ReadonlyMap<string, ReadonlyMap<string, AstNode>>;
}

const parseOwnedTarget = (spec: string): Option.Option<OwnedTarget> => {
  const hashIndex = Str.indexOf("#")(spec);
  if (Option.isNone(hashIndex)) {
    return Option.none();
  }
  const prodPath = Str.slice(START, hashIndex.value)(spec);
  const symbol = Str.slice(hashIndex.value + HASH_LENGTH)(spec);
  if (Str.isEmpty(prodPath) || Str.isEmpty(symbol)) {
    return Option.none();
  }
  return Option.some({ prodPath, symbol });
};

const loadProductionFile = Effect.fn("loadProductionFile")(function* loadProductionFile(
  root: string,
  directory: string,
  prodPath: string,
) {
  const files = yield* RepositoryFiles;
  const absProd = files.join(root, directory, prodPath);
  const prodText = yield* files.readFile(absProd);
  if (Option.isNone(prodText)) {
    return [prodPath, EMPTY_FUNCTIONS] as const;
  }
  const prodProgram = yield* parseProgram(absProd, prodText.value);
  const fnMap = Option.match(prodProgram, {
    onNone: () => EMPTY_FUNCTIONS,
    onSome: collectDeclaredFunctions,
  });
  return [prodPath, fnMap] as const;
});

const lookupProdFunction = (
  prodByPath: ReadonlyMap<string, ReadonlyMap<string, AstNode>>,
  spec: string,
): Option.Option<AstNode> =>
  pipe(
    parseOwnedTarget(spec),
    Option.flatMap(({ prodPath, symbol }) =>
      pipe(
        Option.fromNullishOr(prodByPath.get(prodPath)),
        Option.flatMap((fns) => Option.fromNullishOr(fns.get(symbol))),
      ),
    ),
  );

const checkOwnedSpec = (
  context: TestFileContext,
  call: OracleCall,
  spec: string,
): Option.Option<Problem> => {
  const prodFn = lookupProdFunction(context.prodByPath, spec);
  if (Option.isNone(prodFn)) {
    return Option.none();
  }
  const { branches, similarity } = astSimilarity(prodFn.value, call.modelNode);
  if (branches < MIN_BRANCHES || similarity < SIMILARITY_THRESHOLD) {
    return Option.none();
  }
  return Option.some(
    problemAtIndex(RULE)(context.absTestFile, context.testSource)(
      call.modelOffset,
      `oracleProperty model closely mirrors production function ${spec} (Jaccard AST similarity ${similarity.toFixed(PRECISION)} >= ${String(SIMILARITY_THRESHOLD)} across ${String(branches)} branch/loop nodes). Write an independent specification or algebraic model instead of copying the implementation.`,
    ),
  );
};

const loadReferencedProdFiles = Effect.fn("loadReferencedProdFiles")(
  function* loadReferencedProdFiles(
    root: string,
    directory: string,
    oracleCalls: readonly OracleCall[],
  ) {
    const prodPaths = pipe(
      oracleCalls,
      Arr.flatMap((call) => call.owns),
      Arr.map(parseOwnedTarget),
      Arr.getSomes,
      Arr.map((target) => target.prodPath),
      Arr.dedupe,
    );
    const entries = yield* Effect.forEach(
      prodPaths,
      (prodPath) => loadProductionFile(root, directory, prodPath),
      { concurrency: READ_CONCURRENCY },
    );
    return new Map<string, ReadonlyMap<string, AstNode>>(entries);
  },
);

const evaluateOracleCalls = (
  context: TestFileContext,
  oracleCalls: readonly OracleCall[],
): readonly Problem[] =>
  pipe(
    oracleCalls,
    Arr.flatMap((call) =>
      pipe(
        call.owns,
        Arr.map((spec) => checkOwnedSpec(context, call, spec)),
        Arr.getSomes,
      ),
    ),
  );

const readOracleTestProgram = Effect.fn("readOracleTestProgram")(function* readOracleTestProgram(
  absTestFile: string,
) {
  const files = yield* RepositoryFiles;
  const testText = yield* files.readFile(absTestFile);
  if (Option.isNone(testText)) {
    return Option.none();
  }
  const testProgram = yield* parseProgram(absTestFile, testText.value);
  return pipe(
    testProgram,
    Option.map((program) => ({
      oracleCalls: collectOracleCalls(program, collectDeclaredFunctions(program)),
      testSource: testText.value,
    })),
  );
});

const checkOracleTestFile = Effect.fn("checkOracleTestFile")(function* checkOracleTestFile(
  root: string,
  workspace: OracleWorkspace,
  relPath: string,
) {
  const files = yield* RepositoryFiles;
  const absTestFile = files.join(root, workspace.directory, relPath);
  const loaded = yield* readOracleTestProgram(absTestFile);
  if (Option.isNone(loaded) || !Arr.isReadonlyArrayNonEmpty(loaded.value.oracleCalls)) {
    return EMPTY_PROBLEMS;
  }
  const { oracleCalls, testSource } = loaded.value;
  const prodByPath = yield* loadReferencedProdFiles(root, workspace.directory, oracleCalls);
  return evaluateOracleCalls({ absTestFile, testSource, prodByPath }, oracleCalls);
});

export const checkNoCopiedOracleModel = Effect.fn("checkNoCopiedOracleModel")(
  function* checkNoCopiedOracleModel(root: string, workspace: OracleWorkspace) {
    const testFiles = pipe(workspace.srcFiles, Arr.filter(isOracleTestFile));
    if (!Arr.isReadonlyArrayNonEmpty(testFiles)) {
      return EMPTY_PROBLEMS;
    }
    const found = yield* Effect.forEach(
      testFiles,
      (relPath) => checkOracleTestFile(root, workspace, relPath),
      { concurrency: READ_CONCURRENCY },
    );
    return Arr.flatten(found);
  },
);
