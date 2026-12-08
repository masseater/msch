import { PACKAGE_JSON_FILE } from "@r_masseater/node-repo/kestrion";
import { SEPARATOR, isInside } from "@r_masseater/path-kit";
import { problemAtPosition } from "@r_masseater/repo-kit/problem";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { workspaceDirectories } from "#/shared/workspace/index.ts";

/**
 * Rule name under which misplaced and repeated git pattern entries are reported.
 * @hime5 msch.colocated-git-patterns.rule
 */
const RULE: RuleName = "colocated-git-patterns";

/**
 * Git pathspecs finding every .gitignore and .gitattributes in the repository.
 * @hime5 msch.colocated-git-patterns.pattern-files
 */
const PATTERN_FILES = [":(glob)**/.gitignore", ":(glob)**/.gitattributes"] as const;

/**
 * Directory name git reports for the repository root.
 * @hime5 msch.colocated-git-patterns.root
 */
const ROOT = ".";

/**
 * Prefix that re-includes paths a previous pattern excluded.
 * @hime5 msch.colocated-git-patterns.negation
 */
const NEGATION = "!";

/**
 * Prefix of comment lines in git pattern files.
 * @hime5 msch.colocated-git-patterns.comment
 */
const COMMENT = "#";

/**
 * Glob segment matching any number of directories.
 * @hime5 msch.colocated-git-patterns.any-depth
 */
const ANY_DEPTH = "**";

/**
 * Leading segment that lets a pattern match at every depth below its file.
 * @hime5 msch.colocated-git-patterns.floating-prefix
 */
const FLOATING_PREFIX = `${ANY_DEPTH}${SEPARATOR}`;

/**
 * Slashes anchoring a pattern to its file's directory, removed before splitting it into segments.
 * @hime5 msch.colocated-git-patterns.leading-slashes
 */
const LEADING_SLASHES = /^\/+/u;

/**
 * Slashes restricting a pattern to directories, ignored when judging where it applies.
 * @hime5 msch.colocated-git-patterns.trailing-slashes
 */
const TRAILING_SLASHES = /\/+$/u;

/**
 * Whitespace separating a .gitattributes pattern from its attributes.
 * @hime5 msch.colocated-git-patterns.spaces
 */
const SPACES = /\s+/u;

/**
 * One-based start of line and column numbers, also the count of a single workspace.
 * @hime5 msch.colocated-git-patterns.first
 */
const FIRST = 1;

/**
 * Pattern files read and entries checked at once.
 * @hime5 msch.colocated-git-patterns.read-concurrency
 */
const READ_CONCURRENCY = 16;

/**
 * One pattern line of a .gitignore or .gitattributes, with where it is and what attributes it sets.
 */
interface PatternEntry {
  readonly file: string;
  readonly kind: string;
  readonly directory: string;
  readonly line: number;
  readonly pattern: string;
  readonly values: string;
}

/** Strips a leading marker from text when present. */
const withoutPrefix = (prefix: string, text: string): string => {
  if (Str.startsWith(prefix)(text)) {
    return Str.slice(prefix.length)(text);
  }
  return text;
};

/**
 * Tells whether a pattern contains a slash before its end, so git matches it only relative to its
 * file's directory.
 */
const isAnchored = (pattern: string): boolean => {
  const body = withoutPrefix(NEGATION, pattern);
  return pipe(body, Str.replace(TRAILING_SLASHES, ""), Str.includes(SEPARATOR));
};

/** Path segments a pattern matches, measured from the repository root. */
const segmentsOf = ({ directory, pattern }: PatternEntry): readonly string[] => {
  const body = withoutPrefix(NEGATION, pattern);
  const trimmed = pipe(body, Str.replace(LEADING_SLASHES, ""), Str.replace(TRAILING_SLASHES, ""));
  const own = Str.split(SEPARATOR)(trimmed);
  if (directory === ROOT) {
    return own;
  }
  return [...Str.split(SEPARATOR)(directory), ...own];
};

/** Number of path segments in a repository-relative directory. */
const depthOf = (directory: string): number => Str.split(SEPARATOR)(directory).length;

/** Reads one line of a pattern file, skipping blank lines and comments. */
const entryOf =
  (file: string, kind: string, directory: string) =>
  (line: string, index: number): Option.Option<PatternEntry> => {
    const [pattern, ...values] = pipe(Str.trim(line), Str.split(SPACES));
    if (Str.isEmpty(pattern) || Str.startsWith(COMMENT)(pattern)) {
      return Option.none();
    }
    return Option.some({
      file,
      kind,
      directory,
      line: index + FIRST,
      pattern,
      values: Arr.join(values, " "),
    });
  };

/** Reads every pattern line of one .gitignore or .gitattributes file. */
const entriesIn = Effect.fn("entriesIn")(function* entriesIn(root: string, file: string) {
  const files = yield* RepositoryFiles;
  const absolute = files.join(root, file);
  const text = yield* files.readFile(absolute);
  const toEntry = entryOf(absolute, files.basename(file), files.dirname(file));
  return pipe(
    Option.getOrElse(text, () => ""),
    Str.split("\n"),
    Arr.map(toEntry),
    Arr.getSomes,
  );
});

/** Reports a finding at the line of a pattern entry. */
const patternProblem = (entry: PatternEntry, message: string): Problem =>
  problemAtPosition(RULE)(entry.file, { line: entry.line, column: FIRST }, message);

/** Tells where to move an entry that matches only paths inside one or several workspaces. */
const misplacedMessage = (kind: string, workspaces: readonly string[]): string => {
  if (workspaces.length === FIRST) {
    const workspace = Arr.join(workspaces, "");
    return `matches only paths inside the workspace ${workspace}. Move it to ${workspace}/${kind} and write it relative to that directory.`;
  }
  return `matches paths inside the workspaces ${Arr.join(workspaces, ", ")}. Move it to the ${kind} of each workspace that needs it, or start it with **/ when it belongs to a tool any workspace can use.`;
};

/**
 * Workspaces at a given depth whose directories the leading segments of a pattern match, none when
 * those segments cross a double star.
 */
const matchedAtDepth = Effect.fn("matchedAtDepth")(function* matchedAtDepth(
  root: string,
  segments: readonly string[],
  depth: number,
) {
  const files = yield* RepositoryFiles;
  const leading = Arr.take(segments, depth);
  if (Arr.contains(leading, ANY_DEPTH)) {
    return [];
  }
  const manifests = yield* files.matchingFiles(root, [
    `:(glob)${Arr.join(leading, SEPARATOR)}${SEPARATOR}${PACKAGE_JSON_FILE}`,
  ]);
  return pipe(
    manifests,
    Arr.map((manifest) => files.dirname(manifest)),
  );
});

/** Keeps only the innermost workspaces, dropping any that contain another one in the list. */
const deepestOf = (inner: readonly string[]): readonly string[] =>
  pipe(
    inner,
    Arr.filter((workspace) => !pipe(inner, Arr.some(isInside(workspace)))),
  );

/** Innermost workspaces below an entry's file whose paths the anchored pattern reaches into. */
const matchedWorkspaces = Effect.fn("matchedWorkspaces")(function* matchedWorkspaces(
  root: string,
  workspaces: readonly string[],
  entry: PatternEntry,
) {
  const segments = segmentsOf(entry);
  const candidates = pipe(
    workspaces,
    Arr.filter(isInside(entry.directory)),
    Arr.filter((workspace) => depthOf(workspace) < segments.length),
  );
  const depths = pipe(candidates, Arr.map(depthOf), Arr.dedupe);
  const matched = yield* Effect.forEach(depths, (depth) => matchedAtDepth(root, segments, depth), {
    concurrency: 1,
  });
  const flat = Arr.flatten(matched);
  return pipe(
    candidates,
    Arr.filter((workspace) => Arr.contains(flat, workspace)),
    deepestOf,
  );
});

/** Reports an anchored entry whose matches all lie inside workspaces below its file. */
const misplaced = Effect.fn("misplaced")(function* misplaced(
  root: string,
  workspaces: readonly string[],
  entry: PatternEntry,
) {
  if (!isAnchored(entry.pattern)) {
    return Option.none<Problem>();
  }
  const deepest = yield* matchedWorkspaces(root, workspaces, entry);
  if (Arr.isReadonlyArrayEmpty(deepest)) {
    return Option.none<Problem>();
  }
  return Option.some(patternProblem(entry, misplacedMessage(entry.kind, deepest)));
});

/** Tells whether a non-negated pattern matches at every depth below its file. */
const isFloating = (pattern: string): boolean =>
  !Str.startsWith(NEGATION)(pattern) &&
  (!isAnchored(pattern) || Str.startsWith(FLOATING_PREFIX)(pattern));

/**
 * Form of a pattern that matches at its own directory level and could be covered by an enclosing
 * floating pattern.
 */
const ownLevelName = (pattern: string): Option.Option<string> => {
  if (isFloating(pattern)) {
    return Option.some(pattern);
  }
  const name = withoutPrefix(SEPARATOR, pattern);
  return Option.liftPredicate(name, (own) => isFloating(own) && !isAnchored(own));
};

/** Tells whether two patterns name the same path, allowing a trailing slash on the inner one. */
const sameName = (outer: string, name: string): boolean => {
  if (outer === name) {
    return true;
  }
  return Str.endsWith(SEPARATOR)(name) && `${outer}${SEPARATOR}` === name;
};

/**
 * Tells whether an enclosing entry already applies the same pattern and attributes to the entry's
 * directory.
 */
const coveredBy =
  (entry: PatternEntry, name: string) =>
  (outer: PatternEntry): boolean =>
    outer.kind === entry.kind &&
    outer.values === entry.values &&
    isFloating(outer.pattern) &&
    isInside(outer.directory)(entry.directory) &&
    sameName(outer.pattern, name);

/** Names the file an enclosing entry sits in, for the repeat message. */
const outerName = ({ directory, kind }: PatternEntry): string => {
  if (directory === ROOT) {
    return `the root ${kind}`;
  }
  return `${directory}/${kind}`;
};

/** Reports an entry that an enclosing pattern file already applies. */
const repeated =
  (entries: readonly PatternEntry[]) =>
  (entry: PatternEntry): Option.Option<Problem> => {
    const outer = pipe(
      ownLevelName(entry.pattern),
      Option.flatMap((name) => pipe(entries, Arr.findFirst(coveredBy(entry, name)))),
    );
    return pipe(
      outer,
      Option.map((found) =>
        patternProblem(
          entry,
          `repeats ${found.pattern} from ${outerName(found)}, which already applies here. Delete it.`,
        ),
      ),
    );
  };

/**
 * Reports .gitignore and .gitattributes entries that belong in a workspace's own file or repeat an
 * enclosing one, so each pattern lives next to what it governs.
 * @internal
 */
export const checkColocatedGitPatterns = Effect.fn("checkColocatedGitPatterns")(
  function* checkColocatedGitPatterns(root: string) {
    const files = yield* RepositoryFiles;
    const patternFiles = yield* files.matchingFiles(root, PATTERN_FILES);
    const read = yield* Effect.forEach(patternFiles, (file) => entriesIn(root, file), {
      concurrency: READ_CONCURRENCY,
    });
    const entries = Arr.flatten(read);
    const workspaces = yield* workspaceDirectories(root);
    const misplacedFound = yield* Effect.forEach(
      entries,
      (entry) => misplaced(root, workspaces, entry),
      { concurrency: READ_CONCURRENCY },
    );
    const repeatedFound = pipe(entries, Arr.map(repeated(entries)));
    return Arr.getSomes([...misplacedFound, ...repeatedFound]);
  },
);
