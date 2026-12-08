import type { Problem } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, HashSet, Option, Boolean as Bool, pipe } from "effect";

import { matched } from "./comment-allowances.ts";
import { isSuppression, problemOf, unreadableProblem } from "./comment-problems.ts";
import { commentsWith, loadGrammars } from "./comment-readers.ts";
import { rootSettings, unusedAllowances } from "./comment-settings.ts";
import type { RootSettings } from "./comment-settings.ts";
import type { FoundComment } from "./found-comment.ts";
import { readerOf } from "./reader-of.ts";
import { scannedFiles } from "./scanned-files.ts";
import type { Listed } from "./scanned-files.ts";

/** @hime5 msch.comments.read-concurrency */
const READ_CONCURRENCY = 64;

/** @hime5 msch.comments.scanned */
interface Scanned {
  readonly problems: readonly Problem[];
  readonly used: readonly number[];
}

/** @hime5 msch.comments.nothing */
const NOTHING: Scanned = { problems: [], used: [] };

/** @hime5 msch.comments.scanning */
interface Scanning {
  readonly allowances: RootSettings["allow"];
  readonly comments: ReturnType<typeof commentsWith>;
}

const scanFile =
  ({ allowances, comments }: Scanning) =>
  ({ name, file }: Listed, source: string): Effect.Effect<Scanned> => {
    const toProblem = problemOf(file, source);
    const usedBy = (comment: FoundComment): readonly number[] =>
      Bool.match(isSuppression(comment), {
        onTrue: () => [],
        onFalse: () => matched(allowances, { name, source, comment }),
      });
    return Option.match(readerOf(name)(source), {
      onNone: () => Effect.succeed(NOTHING),
      onSome: (reader) =>
        comments(reader, source).pipe(
          Effect.map((found): Scanned => ({
            problems: pipe(
              found,
              Arr.filter((comment) => Arr.isReadonlyArrayEmpty(usedBy(comment))),
              Arr.map(toProblem),
            ),
            used: pipe(found, Arr.flatMap(usedBy)),
          })),
          Effect.catchTag("CommentsUnreadable", ({ message }) =>
            Effect.succeed({ problems: [unreadableProblem(file, source)(message)], used: [] }),
          ),
        ),
    });
  };

/** @internal */
export const checkComments = Effect.fn("checkComments")(function* checkComments(root: string) {
  const files = yield* RepositoryFiles;
  const settings = yield* rootSettings(root);
  const scanned = yield* scannedFiles(root);
  const grammars = yield* loadGrammars();
  const scan = scanFile({ allowances: settings.allow, comments: commentsWith(grammars) });
  const found = yield* Effect.forEach(
    scanned,
    (entry) =>
      files.readFile(entry.file).pipe(
        Effect.flatMap(
          Option.match({
            onNone: () => Effect.succeed(NOTHING),
            onSome: (source) => scan(entry, source),
          }),
        ),
      ),
    { concurrency: READ_CONCURRENCY },
  );
  const used = HashSet.fromIterable(
    pipe(
      found,
      Arr.flatMap(({ used: indexes }) => indexes),
    ),
  );
  const unused = yield* unusedAllowances(root, settings, used);
  return [
    ...pipe(
      found,
      Arr.flatMap(({ problems }) => problems),
    ),
    ...unused,
  ];
});
