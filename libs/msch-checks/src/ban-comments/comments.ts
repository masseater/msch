import { cachedScanText } from "@r_masseater/msch-workspace/file-results";
import { problemsCodec } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, Option, Predicate, Schema, pipe } from "effect";

import { isAllowed } from "./comment-allowances.ts";
import type { Allowance } from "./comment-allowances.ts";
import { isSuppression, problemOf, unreadableProblem } from "./comment-problems.ts";
import { commentsWith, loadGrammars } from "./comment-readers.ts";
import { DEFAULT_ALLOWANCES } from "./default-allowances.ts";
import type { FoundComment } from "./found-comment.ts";
import { readerOf } from "./reader-of.ts";
import { scannedFiles } from "./scanned-files.ts";
import type { Listed } from "./scanned-files.ts";

type Problems = ReturnType<typeof problemsCodec>["Type"];

/** @hime5 msch.comments.allowances-json */
const AllowancesJson = Schema.fromJsonString(Schema.Unknown);

/** @hime5 msch.comments.scanning */
interface Scanning {
  readonly allowances: readonly Allowance[];
  readonly comments: ReturnType<typeof commentsWith>;
}

const scanFile =
  ({ allowances, comments }: Scanning) =>
  ({ name, file }: Listed, source: string): Effect.Effect<Problems> => {
    const passes = (comment: FoundComment): boolean =>
      !isSuppression(comment) && isAllowed(allowances, { name, comment });
    return Option.match(readerOf(name)(source), {
      onNone: () => Effect.succeed([]),
      onSome: (reader) =>
        comments(reader, source).pipe(
          Effect.map((found) =>
            pipe(found, Arr.filter(Predicate.not(passes)), Arr.map(problemOf(file, source))),
          ),
          Effect.catchTag("CommentsUnreadable", ({ message }) =>
            Effect.succeed([unreadableProblem(file, source)(message)]),
          ),
        ),
    });
  };

/** @internal */
export const commentsAllowing = Effect.fn(function* commentsAllowing(
  root: string,
  allowances: readonly Allowance[],
) {
  const listed = yield* scannedFiles(root);
  const grammars = yield* loadGrammars();
  const salt = yield* Schema.encodeEffect(AllowancesJson)(allowances).pipe(Effect.orDie);
  return yield* cachedScanText({
    root,
    name: "comments",
    salt: [salt],
    codec: problemsCodec(),
  })(listed, scanFile({ allowances, comments: commentsWith(grammars) }));
});

/** @internal */
export const checkComments = Effect.fn(function* checkComments(root: string) {
  return yield* commentsAllowing(root, DEFAULT_ALLOWANCES);
});
