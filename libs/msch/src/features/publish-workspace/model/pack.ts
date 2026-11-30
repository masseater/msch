import { mustSucceed } from "@r_masseater/masseater-utils/github-workflow";
import { Effect, FileSystem, Path } from "effect";

import { packHookEnv } from "./pack-hook.ts";
import { isPlugin, lockPlugin } from "./plugin-lock.ts";

const TARBALL = "package.tgz";

/** @internal */
export const pack = Effect.fn("publish.pack")(function* pack(directory: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const temporary = yield* fileSystem.makeTempDirectoryScoped();
  const tarball = path.join(temporary, TARBALL);
  const plugin = yield* isPlugin(directory);
  const env = yield* packHookEnv(temporary, plugin);
  yield* mustSucceed({
    command: "vp",
    args: ["pm", "pack", "--out", tarball],
    env,
    cwd: directory,
  });
  if (plugin) {
    yield* lockPlugin(tarball, temporary);
  }
  return tarball;
});
