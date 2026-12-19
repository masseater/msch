import { mustSucceed } from "@r_masseater/node-repo/github-workflow";
import { Effect, FileSystem, Path } from "effect";

import { MDLCT_BIN } from "#/publish-workspace/mdlct.ts";

import { packHookEnv } from "./pack-hook.ts";
import { isPlugin, lockPlugin, unpacked } from "./plugin-lock.ts";
import { workspacePins } from "./workspace-pins.ts";

/** @hime5 msch.pack.tarball */
const TARBALL = "package.tgz";

/** @hime5 msch.pack.packed-root */
const PACKED_ROOT = "package";

/** @hime5 msch.pack.skills-directory */
const SKILLS = "skills";

const writeIntent = Effect.fn("publish.writeIntent")(function* writeIntent(
  tarball: string,
  temporary: string,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const unpackedTo = path.join(temporary, "intent");
  const root = yield* unpacked(tarball, unpackedTo);
  if (!(yield* fileSystem.exists(path.join(root, SKILLS)))) {
    return;
  }
  yield* mustSucceed({ command: "node", args: [MDLCT_BIN, "intent", root] });
  yield* mustSucceed({ command: "tar", args: ["-czf", tarball, "-C", unpackedTo, PACKED_ROOT] });
});

const finishTarball = Effect.fn("publish.finishTarball")(function* finishTarball(
  tarball: string,
  temporary: string,
  plugin: boolean,
) {
  if (plugin) {
    yield* lockPlugin(tarball, temporary);
  }
  yield* writeIntent(tarball, temporary);
});

/** @internal */
export const pack = Effect.fn("publish.pack")(function* pack(directory: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const temporary = yield* fileSystem.makeTempDirectoryScoped();
  const tarball = path.join(temporary, TARBALL);
  const plugin = yield* isPlugin(directory);
  const pins = yield* workspacePins(directory);
  const env = yield* packHookEnv(temporary, { plugin, pins });
  yield* mustSucceed({
    command: "vp",
    args: ["pm", "pack", "--out", tarball],
    env,
    cwd: directory,
  });
  yield* finishTarball(tarball, temporary, plugin);
  return tarball;
});
