import { PACKAGE_JSON_FILE } from "@r_masseater/node-repo/kestrion";
import { SEPARATOR, isInside } from "@r_masseater/path-kit";
import { problemAtPosition } from "@r_masseater/repo-kit/problem";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { workspaceDirectories } from "#/shared/workspace/index.ts";

/** @hime5 msch.colocated-git-patterns.rule Rule name under which misplaced and repeated git pattern entries are reported. */
const RULE: RuleName = "colocated-git-patterns";

/** @hime5 msch.colocated-git-patterns.pattern-files Git pathspecs finding every .gitignore and .gitattributes in the repository. */
const PATTERN_FILES = [":(glob)**/.gitignore", ":(glob)**/.gitattributes"] as const;

/** @hime5 msch.colocated-git-patterns.root Directory name git reports for the repository root. */
const ROOT = ".";

/** @hime5 msch.colocated-git-patterns.negation Prefix that re-includes paths a previous pattern excluded. */
const NEGATION = "!";

/** @hime5 msch.colocated-git-patterns.comment Prefix of comment lines in git pattern files. */
const COMMENT = "#";

/** @hime5 msch.colocated-git-patterns.any-depth Glob segment matching any number of directories. */
const ANY_DEPTH = "**";

/** @hime5 msch.colocated-git-patterns.floating-prefix Leading segment that lets a pattern match at every depth below its file. */
const FLOATING_PREFIX = `${ANY_DEPTH}${SEPARATOR}`;

/** @hime5 msch.colocated-git-patterns.leading-slashes Slashes anchoring a pattern to its file's directory, removed before splitting it into segments. */
const LEADING_SLASHES = /^\/+/u;

/** @hime5 msch.colocated-git-patterns.trailing-slashes Slashes restricting a pattern to directories, ignored when judging where it applies. */
const TRAILING_SLASHES = /\/+$/u;

/** @hime5 msch.colocated-git-patterns.spaces Whitespace separating a .gitattributes pattern from its attributes. */
const SPACES = /\s+/u;

/** @hime5 msch.colocated-git-patterns.first One-based start of line and column numbers, also the count of a single workspace. */
const FIRST = 1;

/** @hime5 msch.colocated-git-patterns.read-concurrency Pattern files read and entries checked at once. */
const READ_CONCURRENCY = 16;

interface PatternEntry {
  readonly file: string;
  readonly kind: string;
  readonly directory: string;
  readonly line: number;
  readonly pattern: string;
  readonly values: string;
}

const withoutPrefix = (prefix: string, text: string): string => {
  if (Str.startsWith(prefix)(text)) {
    return Str.slice(prefix.length)(text);
  }
  return text;
};

const isAnchored = (pattern: string): boolean => {
  const body = withoutPrefix(NEGATION, pattern);
  return pipe(body, Str.replace(TRAILING_SLASHES, ""), Str.includes(SEPARATOR));
};

const segmentsOf = ({ directory, pattern }: PatternEntry): readonly string[] => {
  const body = withoutPrefix(NEGATION, pattern);
  const trimmed = pipe(body, Str.replace(LEADING_SLASHES, ""), Str.replace(TRAILING_SLASHES, ""));
  const own = Str.split(SEPARATOR)(trimmed);
  if (directory === ROOT) {
    return own;
  }
  return [...Str.split(SEPARATOR)(directory), ...own];
};

const depthOf = (directory: string): number => Str.split(SEPARATOR)(directory).length;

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

const patternProblem = (entry: PatternEntry, message: string): Problem =>
  problemAtPosition(RULE)(entry.file, { line: entry.line, column: FIRST }, message);

const misplacedMessage = (kind: string, workspaces: readonly string[]): string => {
  if (workspaces.length === FIRST) {
    const workspace = Arr.join(workspaces, "");
    return `matches only paths inside the workspace ${workspace}. Move it to ${workspace}/${kind} and write it relative to that directory.`;
  }
  return `matches paths inside the workspaces ${Arr.join(workspaces, ", ")}. Move it to the ${kind} of each workspace that needs it, or start it with **/ when it belongs to a tool any workspace can use.`;
};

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

const deepestOf = (inner: readonly string[]): readonly string[] =>
  pipe(
    inner,
    Arr.filter((workspace) => !pipe(inner, Arr.some(isInside(workspace)))),
  );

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

const isFloating = (pattern: string): boolean =>
  !Str.startsWith(NEGATION)(pattern) &&
  (!isAnchored(pattern) || Str.startsWith(FLOATING_PREFIX)(pattern));

const ownLevelName = (pattern: string): Option.Option<string> => {
  if (isFloating(pattern)) {
    return Option.some(pattern);
  }
  const name = withoutPrefix(SEPARATOR, pattern);
  return Option.liftPredicate(name, (own) => isFloating(own) && !isAnchored(own));
};

const sameName = (outer: string, name: string): boolean => {
  if (outer === name) {
    return true;
  }
  return Str.endsWith(SEPARATOR)(name) && `${outer}${SEPARATOR}` === name;
};

const coveredBy =
  (entry: PatternEntry, name: string) =>
  (outer: PatternEntry): boolean =>
    outer.kind === entry.kind &&
    outer.values === entry.values &&
    isFloating(outer.pattern) &&
    isInside(outer.directory)(entry.directory) &&
    sameName(outer.pattern, name);

const outerName = ({ directory, kind }: PatternEntry): string => {
  if (directory === ROOT) {
    return `the root ${kind}`;
  }
  return `${directory}/${kind}`;
};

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

/** @internal */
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
