import { run } from "@r_masseater/node-repo/process";
import { Effect, FileSystem, Path } from "effect";

import { AGENT_MD_RULES_BIN } from "./agent-md-rules.ts";
import { packHookEnv } from "./pack-hook.ts";
import { isPlugin, lockPlugin } from "./plugin-lock.ts";
import { repacked, unpacked } from "./tarball.ts";
import { workspacePins } from "./workspace-pins.ts";

/** @hime5 msch.pack.tarball */
const TARBALL = "package.tgz";

/** @hime5 msch.pack.skills-directory */
const SKILLS = "skills";

const writeIntent = Effect.fn(function* writeIntent(tarball: string, temporary: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const unpackedTo = path.join(temporary, "intent");
  const root = yield* unpacked(tarball, unpackedTo);
  if (!(yield* fileSystem.exists(path.join(root, SKILLS)))) {
    return;
  }
  yield* run("node", [AGENT_MD_RULES_BIN, "intent", root], { show: true });
  yield* repacked(tarball, unpackedTo);
});

const finishTarball = Effect.fn(function* finishTarball(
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
export const pack = Effect.fn(function* pack(directory: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const temporary = yield* fileSystem.makeTempDirectoryScoped();
  const tarball = path.join(temporary, TARBALL);
  const plugin = yield* isPlugin(directory);
  const pins = yield* workspacePins(directory);
  const env = yield* packHookEnv(temporary, { plugin, pins });
  yield* run("vp", ["pm", "pack", "--out", tarball], { env, cwd: directory, show: true });
  yield* finishTarball(tarball, temporary, plugin);
  return tarball;
});
