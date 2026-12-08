import { decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Clock, Effect, Option, pipe } from "effect";

/** @hime5 msch.overdue.publish-window Two hours, the time a release is given to reach npm after its version lands on main. */
const PUBLISH_WINDOW_MS = 7_200_000;

/** @internal */
export interface Landed {
  readonly file: string;
  readonly version: string;
}

const versionAt = (
  root: string,
  tip: string,
  { file }: Landed,
): Effect.Effect<Option.Option<string>, never, RepositoryFiles> =>
  RepositoryFiles.pipe(
    Effect.flatMap((files) => files.readAtRevision(root, tip, file)),
    Effect.map((before) =>
      pipe(
        before,
        Option.flatMap(decodePackageJson),
        Option.flatMap(({ version }) => Option.fromUndefinedOr(version)),
      ),
    ),
  );

const publishWindowPassed = (
  root: string,
  { file }: Landed,
): Effect.Effect<boolean, never, RepositoryFiles> =>
  Effect.gen(function* passed() {
    const files = yield* RepositoryFiles;
    const committed = yield* files.committedAt(root, file);
    const now = yield* Clock.currentTimeMillis;
    return Option.exists(committed, (at) => now - at >= PUBLISH_WINDOW_MS);
  });

/** @internal */
export interface Due {
  readonly root: string;
  readonly tip: string;
  readonly sibling: Option.Option<Landed>;
}

/** @internal */
export const overdue = ({
  root,
  tip,
  sibling,
}: Due): Effect.Effect<boolean, never, RepositoryFiles> =>
  Option.match(sibling, {
    onNone: () => Effect.succeed(true),
    onSome: (found) =>
      Effect.gen(function* overdueSibling() {
        const before = yield* versionAt(root, tip, found);
        if (!Option.contains(before, found.version)) {
          return false;
        }
        return yield* publishWindowPassed(root, found);
      }),
  });
