import { baseName, matcher, parent, segments, toPosix } from "@r_masseater/path-kit";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Predicate, String as Str, pipe } from "effect";
import { dirname, normalize } from "pathe";

import { analyzeBoundaryAst } from "./boundary-witness.ts";
import { isBoundaryTestFile, parseProgram } from "./oracle-workspaces.ts";
import type { OracleWorkspace } from "./oracle-workspaces.ts";

/** @hime5 msch.verified-boundary-corpus.rule */
const RULE: RuleName = "verified-boundary-corpus";

/** @hime5 msch.verified-boundary-corpus.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.verified-boundary-corpus.pattern-token-count */
const PATTERN_TOKEN_COUNT = 1;

/** @hime5 msch.verified-boundary-corpus.gitattributes */
const GITATTRIBUTES = ".gitattributes";

/** @hime5 msch.verified-boundary-corpus.vendored-attr */
const VENDORED_ATTR = "linguist-vendored";

/** @hime5 msch.verified-boundary-corpus.dist-segment */
const DIST_SEGMENT = "dist";

/** @hime5 msch.verified-boundary-corpus.license-files */
const LICENSE_FILES = ["LICENSE", "LICENSE.txt", "LICENSE.md", "COPYING", "NOTICE"] as const;

/** @hime5 msch.verified-boundary-corpus.conformance-manifests */
const CONFORMANCE_MANIFESTS = ["Cargo.toml", "go.mod", "pyproject.toml"] as const;

/** @hime5 msch.verified-boundary-corpus.empty-problems */
const EMPTY_PROBLEMS: readonly Problem[] = [];

/** @hime5 msch.verified-boundary-corpus.corpus-context */
interface CorpusContext {
  readonly root: string;
  readonly workspace: OracleWorkspace;
  readonly vendoredPatterns: readonly string[];
}

const parseGitattributesLine = (line: string, prefix: string): Option.Option<string> => {
  const tokens = pipe(Str.split(" ")(line), Arr.filter(Str.isNonEmpty));
  const pattern = Arr.head(tokens);
  if (Option.isNone(pattern)) {
    return Option.none();
  }
  const hasVendored = pipe(
    tokens,
    Arr.drop(PATTERN_TOKEN_COUNT),
    Arr.some((token) => token === VENDORED_ATTR || token === `${VENDORED_ATTR}=true`),
  );
  if (!hasVendored) {
    return Option.none();
  }
  if (Str.isEmpty(prefix)) {
    return Option.some(pattern.value);
  }
  return Option.some(`${prefix}/${pattern.value}`);
};

const parseGitattributesLines = (text: string, prefix: string): readonly string[] =>
  pipe(
    Str.split("\n")(text),
    Arr.map(Str.trim),
    Arr.filter((line) => Str.isNonEmpty(line) && !Str.startsWith("#")(line)),
    Arr.map((line) => parseGitattributesLine(line, prefix)),
    Arr.getSomes,
  );

const vendoredPatternsIn = Effect.fn("vendoredPatternsIn")(function* vendoredPatternsIn(
  root: string,
  directory: string,
) {
  const files = yield* RepositoryFiles;
  const rootText = yield* files.readFile(files.join(root, GITATTRIBUTES));
  const wsText = yield* files.readFile(files.join(root, directory, GITATTRIBUTES));
  const rootPatterns = Option.match(rootText, {
    onNone: (): readonly string[] => [],
    onSome: (text) => parseGitattributesLines(text, ""),
  });
  const wsPatterns = Option.match(wsText, {
    onNone: (): readonly string[] => [],
    onSome: (text) => parseGitattributesLines(text, toPosix(directory)),
  });
  return [...rootPatterns, ...wsPatterns];
});

const ancestorDirsBelowRoot = (repoRelPath: string): readonly string[] => {
  const dirs: string[] = [];
  let current = toPosix(normalize(repoRelPath));
  while (Str.isNonEmpty(current) && current !== "." && !Str.startsWith("..")(current)) {
    dirs.push(current);
    const next = parent(current);
    if (Str.isEmpty(next) || next === current) {
      break;
    }
    current = next;
  }
  return dirs;
};

const hasAnyFileInAncestors = Effect.fn("hasAnyFileInAncestors")(function* hasAnyFileInAncestors(
  root: string,
  repoRelPath: string,
  filenames: readonly string[],
) {
  const files = yield* RepositoryFiles;
  const ancestors = ancestorDirsBelowRoot(repoRelPath);
  for (const dir of ancestors) {
    for (const name of filenames) {
      const exists = yield* files.exists(files.join(root, dir, name));
      if (exists) {
        return true;
      }
    }
  }
  return false;
});

const isStaticallyBacked = (repoRel: string, vendoredPatterns: readonly string[]): boolean => {
  const isDist = pipe(
    segments(repoRel),
    Arr.some((segment) => segment === DIST_SEGMENT),
  );
  return isDist || matcher(vendoredPatterns)(repoRel);
};

const isVerifiedCorpusPath = Effect.fn("isVerifiedCorpusPath")(function* isVerifiedCorpusPath(
  context: CorpusContext,
  testRelPath: string,
  candidatePath: string,
) {
  const testDir = dirname(`${toPosix(context.workspace.directory)}/${toPosix(testRelPath)}`);
  const repoRel = toPosix(normalize(`${testDir}/${candidatePath}`));
  if (isStaticallyBacked(repoRel, context.vendoredPatterns)) {
    return true;
  }
  if (yield* hasAnyFileInAncestors(context.root, repoRel, LICENSE_FILES)) {
    return true;
  }
  return yield* hasAnyFileInAncestors(context.root, repoRel, CONFORMANCE_MANIFESTS);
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
