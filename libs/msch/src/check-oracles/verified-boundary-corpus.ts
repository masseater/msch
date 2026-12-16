import { baseName, toPosix } from "@r_masseater/quinvaro/path";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Predicate, pipe } from "effect";
import { dirname, normalize } from "pathe";

import { analyzeBoundaryAst } from "./boundary-witness.ts";
import { hasCorpusProvenance, vendoredPatternsIn } from "./corpus-provenance.ts";
import { isBoundaryTestFile, parseProgram } from "./oracle-workspaces.ts";
import type { OracleWorkspace } from "./oracle-workspaces.ts";

/** @hime5 msch.verified-boundary-corpus.rule */
const RULE: RuleName = "verified-boundary-corpus";

/** @hime5 msch.verified-boundary-corpus.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.verified-boundary-corpus.empty-problems */
const EMPTY_PROBLEMS: readonly Problem[] = [];

/** @hime5 msch.verified-boundary-corpus.corpus-context */
interface CorpusContext {
  readonly root: string;
  readonly workspace: OracleWorkspace;
  readonly vendoredPatterns: readonly string[];
}

const isVerifiedCorpusPath = Effect.fn("isVerifiedCorpusPath")(function* isVerifiedCorpusPath(
  context: CorpusContext,
  testRelPath: string,
  candidatePath: string,
) {
  const testDir = dirname(`${toPosix(context.workspace.directory)}/${toPosix(testRelPath)}`);
  const repoRel = toPosix(normalize(`${testDir}/${candidatePath}`));
  return yield* hasCorpusProvenance({
    root: context.root,
    repoRel,
    stopAtDir: "",
    vendoredPatterns: context.vendoredPatterns,
    allowDist: true,
  });
});

const verifyCandidatePaths = Effect.fn("verifyCandidatePaths")(function* verifyCandidatePaths(
  context: CorpusContext,
  relPath: string,
  candidatePaths: readonly string[],
) {
  const files = yield* RepositoryFiles;
  const absFile = files.join(context.root, context.workspace.directory, relPath);
  if (!Arr.isReadonlyArrayNonEmpty(candidatePaths)) {
    return Option.some(
      problemInFile(RULE)(
        absFile,
        `${baseName(relPath)} uses disk file reads as its only boundary witness without a statically verifiable corpus path backed by LICENSE, .gitattributes linguist-vendored, cross-language conformance data, or dist/ build artifacts.`,
      ),
    );
  }
  const verifications = yield* Effect.forEach(
    candidatePaths,
    (candidate) => isVerifiedCorpusPath(context, relPath, candidate),
    { concurrency: READ_CONCURRENCY },
  );
  if (pipe(verifications, Arr.some(Predicate.isTruthy))) {
    return Option.none<Problem>();
  }
  return Option.some(
    problemInFile(RULE)(
      absFile,
      `${baseName(relPath)} reads local files (${Arr.join(candidatePaths, ", ")}) as its only boundary witness, but none are backed by LICENSE, .gitattributes linguist-vendored, cross-language conformance data, or dist/ build artifacts.`,
    ),
  );
});

const readBoundaryProgram = Effect.fn("readBoundaryProgram")(function* readBoundaryProgram(
  context: CorpusContext,
  relPath: string,
) {
  const files = yield* RepositoryFiles;
  const absFile = files.join(context.root, context.workspace.directory, relPath);
  const text = yield* files.readFile(absFile);
  if (Option.isNone(text)) {
    return Option.none();
  }
  return yield* parseProgram(absFile, text.value);
});

const checkBoundaryFile = Effect.fn("checkBoundaryFile")(function* checkBoundaryFile(
  context: CorpusContext,
  relPath: string,
) {
  const program = yield* readBoundaryProgram(context, relPath);
  if (Option.isNone(program)) {
    return Option.none<Problem>();
  }
  const analysis = analyzeBoundaryAst(program.value);
  if (analysis.hasNonFileWitness || !analysis.hasFileRead) {
    return Option.none<Problem>();
  }
  return yield* verifyCandidatePaths(context, relPath, analysis.candidatePaths);
});

export const checkVerifiedBoundaryCorpus = Effect.fn("checkVerifiedBoundaryCorpus")(
  function* checkVerifiedBoundaryCorpus(root: string, workspace: OracleWorkspace) {
    const boundaryFiles = pipe(workspace.srcFiles, Arr.filter(isBoundaryTestFile));
    if (!Arr.isReadonlyArrayNonEmpty(boundaryFiles)) {
      return EMPTY_PROBLEMS;
    }
    const vendoredPatterns = yield* vendoredPatternsIn(root, workspace.directory);
    const context: CorpusContext = { root, workspace, vendoredPatterns };
    const found = yield* Effect.forEach(
      boundaryFiles,
      (relPath) => checkBoundaryFile(context, relPath),
      { concurrency: READ_CONCURRENCY },
    );
    return Arr.getSomes(found);
  },
);
