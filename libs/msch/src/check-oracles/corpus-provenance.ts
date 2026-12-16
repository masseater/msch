import { matcher } from "@r_masseater/quinvaro/glob";
import { parent, segments, toPosix } from "@r_masseater/quinvaro/path";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import { normalize } from "pathe";

/** @hime5 msch.corpus-provenance.pattern-token-count */
const PATTERN_TOKEN_COUNT = 1;

/** @hime5 msch.corpus-provenance.gitattributes */
const GITATTRIBUTES = ".gitattributes";

/** @hime5 msch.corpus-provenance.vendored-attr */
const VENDORED_ATTR = "linguist-vendored";

/** @hime5 msch.corpus-provenance.dist-segment */
const DIST_SEGMENT = "dist";

/** @hime5 msch.corpus-provenance.license-files */
const LICENSE_FILES = ["LICENSE", "LICENSE.txt", "LICENSE.md", "COPYING", "NOTICE"] as const;

/** @hime5 msch.corpus-provenance.conformance-manifests */
const CONFORMANCE_MANIFESTS = ["Cargo.toml", "go.mod", "pyproject.toml"] as const;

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

export const vendoredPatternsIn = Effect.fn("vendoredPatternsIn")(function* vendoredPatternsIn(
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

const ancestorDirsBelowPath = (normalizedPath: string, stopAt: string): readonly string[] => {
  const dirs: string[] = [];
  let current = parent(toPosix(normalize(normalizedPath)));
  const normalizedStop = toPosix(normalize(stopAt));
  while (
    Str.isNonEmpty(current) &&
    current !== "." &&
    current !== normalizedStop &&
    !Str.startsWith("..")(current)
  ) {
    dirs.push(current);
    const next = parent(current);
    if (Str.isEmpty(next) || next === current) {
      break;
    }
    current = next;
  }
  return dirs;
};

const hasAnyFileInDirs = Effect.fn("hasAnyFileInDirs")(function* hasAnyFileInDirs(
  root: string,
  dirs: readonly string[],
  filenames: readonly string[],
) {
  const files = yield* RepositoryFiles;
  for (const dir of dirs) {
    for (const name of filenames) {
      const exists = yield* files.exists(files.join(root, dir, name));
      if (exists) {
        return true;
      }
    }
  }
  return false;
});

export const hasDistSegment = (repoRel: string): boolean =>
  pipe(
    segments(repoRel),
    Arr.some((segment) => segment === DIST_SEGMENT),
  );

/** @hime5 msch.corpus-provenance.check-options */
export interface ProvenanceOptions {
  readonly root: string;
  readonly repoRel: string;
  readonly stopAtDir: string;
  readonly vendoredPatterns: readonly string[];
  readonly allowDist: boolean;
}

export const hasCorpusProvenance = Effect.fn("hasCorpusProvenance")(function* hasCorpusProvenance({
  root,
  repoRel,
  stopAtDir,
  vendoredPatterns,
  allowDist,
}: ProvenanceOptions) {
  const normalized = toPosix(normalize(repoRel));
  if (allowDist && hasDistSegment(normalized)) {
    return true;
  }
  if (matcher(vendoredPatterns)(normalized)) {
    return true;
  }
  const ancestors = [normalized, ...ancestorDirsBelowPath(normalized, stopAtDir)];
  if (yield* hasAnyFileInDirs(root, ancestors, LICENSE_FILES)) {
    return true;
  }
  return yield* hasAnyFileInDirs(root, ancestors, CONFORMANCE_MANIFESTS);
});

/** @hime5 msch.corpus-provenance.read-concurrency */
const READ_CONCURRENCY = 16;

export const filterUnprovenancedFiles = Effect.fn("filterUnprovenancedFiles")(
  function* filterUnprovenancedFiles(
    root: string,
    workspaceDirectory: string,
    candidates: readonly string[],
  ) {
    const vendoredPatterns = yield* vendoredPatternsIn(root, workspaceDirectory);
    const wsDir = toPosix(workspaceDirectory);
    return yield* Effect.filter(
      candidates,
      (relPath) =>
        hasCorpusProvenance({
          root,
          repoRel: `${wsDir}/${toPosix(relPath)}`,
          stopAtDir: wsDir,
          vendoredPatterns,
          allowDist: false,
        }).pipe(Effect.map((backed) => !backed)),
      { concurrency: READ_CONCURRENCY },
    );
  },
);
