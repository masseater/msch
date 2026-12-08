import { problemAtPosition } from "@r_masseater/repo-kit/problem";
import type { Position, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { sessionStartScripts } from "./shell-scripts.ts";

/**
 * Path into a repository dot directory such as .github, .claude, .agents or .cargo, as mentioned in
 * a script.
 * @hime5 msch.session-start-paths.repository-path
 */
const REPOSITORY_PATH = /(?<![\w$./-])\.(?:github|claude|agents|cargo)\/[\w./-]*[\w-]/gu;

/**
 * Rule that flags SessionStart scripts naming files that do not exist.
 * @hime5 msch.session-start-paths.rule
 */
const RULE: RuleName = "session-start-path";

/**
 * How many scripts and mentioned paths are checked at once.
 * @hime5 msch.session-start-paths.read-concurrency
 */
const READ_CONCURRENCY = 16;

/**
 * One-based offset that turns indexes into line and column positions.
 * @hime5 msch.session-start-paths.first
 */
const FIRST = 1;

/** A repository path named in a script and where it appears. */
interface Mention {
  readonly path: string;
  readonly at: Position;
}

/** Finds every repository path a script names, with its line and column. */
const mentionsIn = (source: string): readonly Mention[] =>
  pipe(
    source,
    Str.split("\n"),
    Arr.flatMap((text, index) =>
      pipe(
        text,
        Str.matchAll(REPOSITORY_PATH),
        Arr.fromIterable,
        Arr.map(([path]) => ({
          path,
          at: {
            line: index + FIRST,
            column: pipe(
              Str.indexOf(path)(text),
              Option.map((offset) => offset + FIRST),
              Option.getOrElse(() => FIRST),
            ),
          },
        })),
      ),
    ),
  );

/**
 * Reports paths in SessionStart scripts that are missing, since the hook stops there when a
 * container is built.
 * @internal
 */
export const checkSessionStartPaths = Effect.fn("checkSessionStartPaths")(
  function* checkSessionStartPaths(root: string) {
    const files = yield* RepositoryFiles;
    const scripts = yield* sessionStartScripts(root);
    const found = yield* Effect.forEach(
      scripts,
      Effect.fnUntraced(function* missingIn(name: string) {
        const file = files.join(root, name);
        const source = yield* files.readFile(file);
        const mentions = pipe(
          source,
          Option.map(mentionsIn),
          Option.getOrElse((): readonly Mention[] => []),
        );
        const missing = yield* Effect.filter(
          mentions,
          ({ path }) => Effect.map(files.exists(files.join(root, path)), (exists) => !exists),
          { concurrency: READ_CONCURRENCY },
        );
        return pipe(
          missing,
          Arr.map(({ path, at }) =>
            problemAtPosition(RULE)(
              file,
              at,
              `names ${path}, which is not in the repository. The SessionStart hook stops at this line when a container is built, so later steps never run. Point it at the file's current path.`,
            ),
          ),
        );
      }),
      { concurrency: READ_CONCURRENCY },
    );
    return Arr.flatten(found);
  },
);
