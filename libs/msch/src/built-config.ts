import { Array as Arr, Option, pipe } from "effect";

import type { FallowRepeat } from "#/define-lint-preset/index.ts";

import type { FinalConfig } from "./config-sections.ts";

declare global {
  var mschBuiltConfig: readonly FinalConfig[] | undefined;
  var mschFallowRepeats: readonly FallowRepeat[] | undefined;
}

/** @internal */
export const recordBuilt = <Config extends FinalConfig>(
  config: Config,
  repeats: readonly FallowRepeat[] = [],
): Config => {
  globalThis.mschBuiltConfig = [config];
  globalThis.mschFallowRepeats = repeats;
  return config;
};

/** @internal */
export const lastRepeats = (): readonly FallowRepeat[] => globalThis.mschFallowRepeats ?? [];

/** @internal */
export const forgetBuilt = (): void => {
  globalThis.mschBuiltConfig = [];
  globalThis.mschFallowRepeats = [];
};

/** @internal */
export const lastBuilt = (): Option.Option<FinalConfig> =>
  pipe(Option.fromUndefinedOr(globalThis.mschBuiltConfig), Option.flatMap(Arr.head));
