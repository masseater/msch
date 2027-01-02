import { INSTALL_STATE_FILE, INSTALLED_LOCK_FILE } from "@r_masseater/msch-vocabulary";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect, Option, pipe } from "effect";

export const installFingerprint = Effect.fn(function* installFingerprint(root: string) {
  const files = yield* RepositoryFiles;
  const isFinished = yield* files.exists(files.join(root, INSTALL_STATE_FILE));
  const fingerprint = yield* files.hashFile(files.join(root, INSTALLED_LOCK_FILE));
  return pipe(
    fingerprint,
    Option.filter(() => isFinished),
  );
});
