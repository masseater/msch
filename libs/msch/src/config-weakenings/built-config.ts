import { Array as Arr, Option, pipe } from "effect";

import type { Expectations, FinalConfig } from "./config-sections.ts";

type Additions = Pick<Expectations, "repeats" | "lintOverrides" | "sections">;

declare global {
  var mschBuiltConfig: readonly FinalConfig[] | undefined;
  var mschAdditions: Additions | undefined;
}

/** @hime5 msch.built-config.no-additions */
const NO_ADDITIONS: Additions = { repeats: [], lintOverrides: [], sections: [] };

/** @internal */
export const recordBuilt = <Config extends FinalConfig>(
  config: Config,
  additions: Additions,
): Config => {
  globalThis.mschBuiltConfig = [config];
  globalThis.mschAdditions = additions;
  return config;
};

/** @internal */
export const lastAdditions = (): Additions => globalThis.mschAdditions ?? NO_ADDITIONS;

/** @internal */
export const forgetBuilt = (): void => {
  globalThis.mschBuiltConfig = [];
  globalThis.mschAdditions = NO_ADDITIONS;
};

/** @internal */
export const lastBuilt = (): Option.Option<FinalConfig> =>
  pipe(Option.fromUndefinedOr(globalThis.mschBuiltConfig), Option.flatMap(Arr.head));
