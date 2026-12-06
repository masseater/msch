import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { problemAtPosition } from "#/shared/lib/problem.ts";
import type { Position, RuleName } from "#/shared/lib/problem.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";

import { sessionStartScripts } from "./shell-scripts.ts";

const REPOSITORY_PATH = /(?<![\w$./-])\.(?:github|claude|agents|cargo)\/[\w./-]*[\w-]/gu;
const RULE: RuleName = "session-start-path";
const READ_CONCURRENCY = 16;
const FIRST = 1;

interface Mention {
  readonly path: string;
  readonly at: Position;
}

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

/** @internal */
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
