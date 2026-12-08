import { mustSucceed } from "@r_masseater/node-repo/github-workflow";
import { Effect, FileSystem, Path } from "effect";

import { MDLCT_BIN } from "#/shared/lib/mdlct.ts";

import { packHookEnv } from "./pack-hook.ts";
import { isPlugin, lockPlugin, unpacked } from "./plugin-lock.ts";

/**
 * File name the packed tarball is written to in the temporary directory.
 * @hime5 msch.pack.tarball
 */
const TARBALL = "package.tgz";

/**
 * Top directory npm puts a package's files under inside a tarball.
 * @hime5 msch.pack.packed-root
 */
const PACKED_ROOT = "package";

/**
 * Directory of agent skills whose presence makes packing generate Intent output.
 * @hime5 msch.pack.skills-directory
 */
const SKILLS = "skills";

/**
 * Regenerates a tarball with the Intent files of its agent skills when it ships a skills directory.
 */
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

/** Post-processes a packed tarball by locking a plugin's dependencies and adding Intent output. */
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

/**
 * Packs a workspace into a tarball the way it will be published and returns the tarball's path.
 * @internal
 */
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
  yield* finishTarball(tarball, temporary, plugin);
  return tarball;
});
