import { Array as Arr, Option, pipe } from "effect";

import type { FinalConfig } from "./config-sections.ts";

declare global {
  var mschBuiltConfig: readonly FinalConfig[] | undefined;
}

/** @internal */
export const recordBuilt = <Config extends FinalConfig>(config: Config): Config => {
  globalThis.mschBuiltConfig = [config];
  return config;
};

/** @internal */
export const forgetBuilt = (): void => {
  globalThis.mschBuiltConfig = [];
};

/** @internal */
export const lastBuilt = (): Option.Option<FinalConfig> =>
  pipe(Option.fromUndefinedOr(globalThis.mschBuiltConfig), Option.flatMap(Arr.head));
