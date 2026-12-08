import { Effect, FileSystem, Path } from "effect";

/**
 * File the pnpm pack hook is written to inside the workspace being published.
 * @hime5 msch.pack-hook.hook-file
 */
const HOOK_FILE = "pack-hook.mjs";

/**
 * pnpmfile source that turns exact dependency versions into caret ranges in the packed manifest, so
 * consumers can dedupe.
 * @internal
 * @hime5 msch.pack-hook.widen-ranges
 */
export const WIDEN_RANGES = `const EXACT = /^\\d+\\.\\d+\\.\\d+(?:-[0-9A-Za-z.-]+)?(?:\\+[0-9A-Za-z.-]+)?$/u;
const widen = (held) =>
  held === undefined
    ? undefined
    : Object.fromEntries(Object.entries(held).map(([name, specifier]) => [name, EXACT.test(specifier) ? \`^\${specifier}\` : specifier]));
export const hooks = {
  beforePacking: (manifest) => ({
    ...manifest,
    dependencies: widen(manifest.dependencies),
    peerDependencies: widen(manifest.peerDependencies),
  }),
};
`;

/**
 * pnpmfile source that drops devDependencies from a plugin's packed manifest so it installs locked
 * without them.
 * @internal
 * @hime5 msch.pack-hook.lockable-plugin
 */
export const LOCKABLE_PLUGIN = `export const hooks = {
  beforePacking: ({ devDependencies, ...manifest }) => manifest,
};
`;

/** Chooses the pack hook source for a plugin or an ordinary package. */
const hookOf = (plugin: boolean): string => {
  if (plugin) {
    return LOCKABLE_PLUGIN;
  }
  return WIDEN_RANGES;
};

/**
 * Writes the pack hook into the workspace and returns the environment that makes pnpm load it while
 * packing.
 * @internal
 */
export const packHookEnv = Effect.fn("publish.packHook")(function* packHookEnv(
  directory: string,
  plugin: boolean,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const hook = path.join(directory, HOOK_FILE);
  yield* fileSystem.writeFileString(hook, hookOf(plugin));
  return { pnpm_config_pnpmfile: hook };
});
