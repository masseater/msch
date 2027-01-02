import { readCurrentLockfile } from "@pnpm/lockfile.fs";
import { INSTALLED_LOCK_FILE } from "@r_masseater/msch-vocabulary";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { toolFailed } from "@r_masseater/vpa";
import { Console, Effect, Option } from "effect";

export type InstalledLockfile = NonNullable<Awaited<ReturnType<typeof readCurrentLockfile>>>;

export const installedLockfile = Effect.fn(function* installedLockfile(root: string) {
  const files = yield* RepositoryFiles;
  const directory = files.dirname(files.join(root, INSTALLED_LOCK_FILE));
  return yield* Effect.tryPromise({
    try: () => readCurrentLockfile(directory, { ignoreIncompatible: false }),
    catch: toolFailed("pnpm"),
  }).pipe(
    Effect.map(Option.fromNullishOr),
    Effect.catchTag("VpaError", ({ message }) =>
      Console.error(
        `msch: the installed lockfile could not be read, so no task is cached by its packages: ${message}`,
      ).pipe(Effect.as(Option.none<InstalledLockfile>())),
    ),
  );
});
