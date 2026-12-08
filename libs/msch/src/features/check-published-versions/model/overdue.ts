import { decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Clock, Effect, Option, pipe } from "effect";

/**
 * Two hours, the time a release is given to reach npm after its version lands on main.
 * @hime5 msch.overdue.publish-window
 */
const PUBLISH_WINDOW_MS = 7_200_000;

/**
 * A version that landed on main in a manifest file.
 * @internal
 */
export interface Landed {
  readonly file: string;
  readonly version: string;
}

/** Reads the version a manifest holds at a given commit. */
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

/** Tells whether the commit that set a version is older than the publish window. */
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

/**
 * What decides whether a release is late: the repository, its tip and the sibling version that must
 * go out first.
 * @internal
 */
export interface Due {
  readonly root: string;
  readonly tip: string;
  readonly sibling: Option.Option<Landed>;
}

/**
 * Tells whether a release should already be on npm, because its version is still current and the
 * window has passed.
 * @internal
 */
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
