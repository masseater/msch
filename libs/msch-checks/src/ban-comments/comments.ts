import { cachedScanText } from "@r_masseater/msch-workspace/file-results";
import { problemsCodec } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, HashSet, Option, Boolean as Bool, Schema, pipe } from "effect";

import { CommentAllowance, matched } from "./comment-allowances.ts";
import { isSuppression, problemOf, unreadableProblem } from "./comment-problems.ts";
import { commentsWith, loadGrammars } from "./comment-readers.ts";
import { rootSettings, unusedAllowances } from "./comment-settings.ts";
import type { RootSettings } from "./comment-settings.ts";
import type { FoundComment } from "./found-comment.ts";
import { readerOf } from "./reader-of.ts";
import { scannedFiles } from "./scanned-files.ts";
import type { Listed } from "./scanned-files.ts";

/** @hime5 msch.comments.scanned */
const ScannedSchema = Schema.Struct({
  problems: problemsCodec().to,
  used: Schema.Array(Schema.Finite),
});

type Scanned = typeof ScannedSchema.Type;

/** @hime5 msch.comments.scanned-json */
const ScannedJson = ScannedSchema.pipe(Schema.Array, Schema.fromJsonString);

/** @hime5 msch.comments.allowances-json */
const AllowancesJson = CommentAllowance.pipe(Schema.Array, Schema.fromJsonString);

/** @hime5 msch.comments.nothing */
const NOTHING: Scanned = { problems: [], used: [] };

/** @hime5 msch.comments.scanning */
interface Scanning {
  readonly allowances: RootSettings["allow"];
  readonly comments: ReturnType<typeof commentsWith>;
}

const scanFile =
  ({ allowances, comments }: Scanning) =>
  ({ name, file }: Listed, source: string): Effect.Effect<readonly Scanned[]> => {
    const toProblem = problemOf(file, source);
    const usedBy = (comment: FoundComment): readonly number[] =>
      Bool.match(isSuppression(comment), {
        onTrue: () => [],
        onFalse: () => matched(allowances, { name, comment }),
      });
    const scanned = Option.match(readerOf(name)(source), {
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
    return scanned.pipe(Effect.map((each) => [each]));
  };

/** @internal */
export const checkComments = Effect.fn(function* checkComments(root: string) {
  const settings = yield* rootSettings(root);
  const scanned = yield* scannedFiles(root);
  const grammars = yield* loadGrammars();
  const scan = scanFile({ allowances: settings.allow, comments: commentsWith(grammars) });
  const allowances = yield* Schema.encodeEffect(AllowancesJson)(settings.allow).pipe(Effect.orDie);
  const found = yield* cachedScanText({
    root,
    name: "comments",
    salt: [allowances],
    codec: ScannedJson,
  })(scanned, scan);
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
