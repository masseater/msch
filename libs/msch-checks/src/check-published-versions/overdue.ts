import { decodePackageJson } from "@r_masseater/pnpm-files/npm";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Clock, Effect, Option, Schema, String as Str, pipe } from "effect";

const taggedError = Schema.TaggedError;

/** @hime5 msch.overdue.publish-window */
const PUBLISH_WINDOW_SECONDS = 7200;

/** @hime5 msch.overdue.milliseconds */
const MILLISECONDS = 1000;

/** @hime5 msch.overdue.shallow-answer */
const SHALLOW = "true";

/** @internal */
export class HistoryCutOff extends taggedError<HistoryCutOff, { readonly brand: unique symbol }>()(
  "HistoryCutOff",
  { message: Schema.String },
) {}

/** @hime5 msch.overdue.landed */
interface Landed {
  readonly file: string;
  readonly version: string;
}

const answerOf = Effect.fn(function* answerOf(root: string, args: readonly string[]) {
  const files = yield* RepositoryFiles;
  const answer = yield* files.gitOutput(root, args);
  return pipe(answer, Option.map(Str.trim), Option.filter(Str.isNonEmpty));
});

const cutOff = (tip: string): HistoryCutOff =>
  HistoryCutOff.make({
    message: `this checkout is shallow and has no commit of ${tip} from more than two hours ago, so nothing tells how long a version has been there. Run git fetch --unshallow origin, or check out with a larger fetch-depth.`,
  });

/** @internal */
export const settledRevision = Effect.fn(function* settledRevision(root: string, tip: string) {
  const now = yield* Clock.currentTimeMillis;
  const latest = Math.floor(now / MILLISECONDS) - PUBLISH_WINDOW_SECONDS;
  const until = `--min-age=${String(latest)}`;
  const revision = yield* answerOf(root, ["rev-list", "--max-count=1", until, tip]);
  if (Option.isSome(revision)) {
    return revision;
  }
  const shallow = yield* answerOf(root, ["rev-parse", "--is-shallow-repository"]);
  if (Option.contains(shallow, SHALLOW)) {
    return yield* cutOff(tip);
  }
  return revision;
});

const versionAt = (
  root: string,
  file: string,
  revision: string,
): Effect.Effect<Option.Option<string>, never, RepositoryFiles> =>
  RepositoryFiles.pipe(
    Effect.flatMap((files) => files.readAtRevision(root, revision, file)),
    Effect.map((text) =>
      pipe(
        text,
        Option.flatMap(decodePackageJson),
        Option.flatMap(({ version }) => Option.fromUndefinedOr(version)),
      ),
    ),
  );

/** @internal */
export const heldAt = Effect.fn(function* heldAt(
  root: string,
  revisions: readonly string[],
  { file, version }: Landed,
) {
  const versions = yield* Effect.forEach(revisions, (revision) => versionAt(root, file, revision), {
    concurrency: 1,
  });
  return pipe(versions, Arr.every(Option.contains(version)));
});
