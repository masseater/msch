import { Effect, FileSystem, Path } from "effect";

/** @hime5 msch.pack-hook.hook-file */
const HOOK_FILE = "pack-hook.mjs";

/**
 * @hime5 msch.pack-hook.widen-ranges
 * @internal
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
 * @hime5 msch.pack-hook.lockable-plugin
 * @internal
 */
export const LOCKABLE_PLUGIN = `export const hooks = {
  beforePacking: ({ devDependencies, ...manifest }) => manifest,
};
`;

const hookOf = (plugin: boolean): string => {
  if (plugin) {
    return LOCKABLE_PLUGIN;
  }
  return WIDEN_RANGES;
};

/** @internal */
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
