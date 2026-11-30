import { mustSucceed } from "@r_masseater/masseater-utils/github-workflow";
import { readVersionedPackageJson } from "@r_masseater/masseater-utils/kestrion/npm";
import { Effect, FileSystem, Option, Path, Record as Rec, pipe } from "effect";

const PLUGIN_FILE = ".claude-plugin/plugin.json";
const PACKED_ROOT = "package";
const NPM_LOCK = "package-lock.json";
const NPM_REGISTRY = "https://registry.npmjs.org/";

/** @internal */
export const PLUGIN_LOCK = "npm-shrinkwrap.json";

/** @internal */
export const NPM_QUIET = ["--ignore-scripts", "--no-audit", "--no-fund"];

/** @internal */
export const isPlugin = Effect.fn("publish.isPlugin")(function* isPlugin(directory: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  return yield* fileSystem.exists(path.join(directory, PLUGIN_FILE));
});

/** @internal */
export const unpacked = Effect.fn("publish.unpacked")(function* unpacked(
  tarball: string,
  directory: string,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* fileSystem.makeDirectory(directory, { recursive: true });
  yield* mustSucceed({ command: "tar", args: ["-xzf", tarball, "-C", directory] });
  return path.join(directory, PACKED_ROOT);
});

/** @internal */
export const installsDependencies = Effect.fn("publish.installsDependencies")(
  function* installsDependencies(root: string) {
    const { dependencies } = yield* readVersionedPackageJson(root);
    return pipe(
      Option.fromUndefinedOr(dependencies),
      Option.exists((held) => !Rec.isEmptyRecord(held)),
    );
  },
);

/** @internal */
export const lockPlugin = Effect.fn("publish.lockPlugin")(function* lockPlugin(
  tarball: string,
  temporary: string,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const directory = path.join(temporary, "locked");
  const root = yield* unpacked(tarball, directory);
  if (!(yield* installsDependencies(root))) {
    return;
  }
  yield* mustSucceed({
    command: "npm",
    args: ["install", "--package-lock-only", `--registry=${NPM_REGISTRY}`, ...NPM_QUIET],
    cwd: root,
  });
  yield* fileSystem.rename(path.join(root, NPM_LOCK), path.join(root, PLUGIN_LOCK));
  yield* mustSucceed({ command: "tar", args: ["-czf", tarball, "-C", directory, PACKED_ROOT] });
});
