import { Array as Arr, Option, pipe } from "effect";

import type { FinalConfig } from "./config-sections.ts";

declare global {
  var mschBuiltConfig: readonly FinalConfig[] | undefined;
}

/**
 * Keeps the config msch just built in a global, so the checks can compare a repository's config
 * against it.
 * @internal
 */
export const recordBuilt = <Config extends FinalConfig>(config: Config): Config => {
  globalThis.mschBuiltConfig = [config];
  return config;
};

/**
 * Clears the recorded config, so a later check does not see a stale one.
 * @internal
 */
export const forgetBuilt = (): void => {
  globalThis.mschBuiltConfig = [];
};

/**
 * Returns the config msch built last, if any.
 * @internal
 */
export const lastBuilt = (): Option.Option<FinalConfig> =>
  pipe(Option.fromUndefinedOr(globalThis.mschBuiltConfig), Option.flatMap(Arr.head));
