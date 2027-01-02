import { Effect, FileSystem, Path } from "effect";

/** @hime5 msch.pack-hook.hook-file */
const HOOK_FILE = "pack-hook.mjs";

/** @hime5 msch.pack-hook.pin-workspace-versions */
const PIN_WORKSPACE_VERSIONS = `const pinned = (manifest) =>
  Object.fromEntries(
    Object.entries(PINS)
      .filter(([section]) => manifest[section] !== undefined)
      .map(([section, versions]) => [section, { ...manifest[section], ...versions }]),
  );
`;

/** @hime5 msch.pack-hook.widen-ranges */
const WIDEN_RANGES = `const EXACT = /^\\d+\\.\\d+\\.\\d+(?:-[0-9A-Za-z.-]+)?(?:\\+[0-9A-Za-z.-]+)?$/u;
const scopeOf = (name) => (name.startsWith("@") ? name.slice(0, name.indexOf("/") + 1) : undefined);
const signFor = (own, name) => (own !== undefined && scopeOf(name) === own ? "~" : "^");
const widen = (own, held) =>
  held === undefined
    ? undefined
    : Object.fromEntries(
        Object.entries(held).map(([name, specifier]) => [
          name,
          EXACT.test(specifier) ? \`\${signFor(own, name)}\${specifier}\` : specifier,
        ]),
      );
export const hooks = {
  beforePacking: (manifest) => {
    const own = { ...manifest, ...pinned(manifest) };
    return {
      ...own,
      dependencies: widen(scopeOf(own.name), own.dependencies),
      peerDependencies: widen(scopeOf(own.name), own.peerDependencies),
    };
  },
};
`;

/** @hime5 msch.pack-hook.lockable-plugin */
const LOCKABLE_PLUGIN = `export const hooks = {
  beforePacking: ({ devDependencies, ...manifest }) => ({ ...manifest, ...pinned(manifest) }),
};
`;

const pinsLine = (pins: string): string => `const PINS = ${pins};\n`;

/** @internal */
export const widenRanges = (pins: string): string =>
  `${pinsLine(pins)}${PIN_WORKSPACE_VERSIONS}${WIDEN_RANGES}`;

/** @internal */
export const lockablePlugin = (pins: string): string =>
  `${pinsLine(pins)}${PIN_WORKSPACE_VERSIONS}${LOCKABLE_PLUGIN}`;

const hookOf = (plugin: boolean, pins: string): string => {
  if (plugin) {
    return lockablePlugin(pins);
  }
  return widenRanges(pins);
};

/** @internal */
export const packHookEnv = Effect.fn(function* packHookEnv(
  directory: string,
  { plugin, pins }: { readonly plugin: boolean; readonly pins: string },
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const hook = path.join(directory, HOOK_FILE);
  yield* fileSystem.writeFileString(hook, hookOf(plugin, pins));
  return { pnpm_config_pnpmfile: hook };
});
