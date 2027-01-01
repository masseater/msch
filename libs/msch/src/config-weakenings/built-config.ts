import { Array as Arr, Effect, Option, pipe } from "effect";

import type { Expectations, FinalConfig } from "./config-sections.ts";

export type Additions = Pick<Expectations, "refused" | "repeats" | "lintOverrides" | "sections">;

declare global {
  var mschBuiltConfig: readonly FinalConfig[] | undefined;
  var mschAdditions: Additions | undefined;
}

/** @hime5 msch.built-config.no-additions */
const NO_ADDITIONS: Additions = {
  refused: [],
  repeats: [],
  lintOverrides: [],
  sections: [],
};

/** @internal */
export const recordBuilt = (config: FinalConfig, additions: Additions): Effect.Effect<void> =>
  Effect.sync(() => {
    globalThis.mschBuiltConfig = [config];
    globalThis.mschAdditions = additions;
  });

/** @internal */
export const lastAdditions = (): Additions => globalThis.mschAdditions ?? NO_ADDITIONS;

/**
 * @hime5 msch.built-config.forget-built
 * @internal
 */
export const forgetBuilt = Effect.sync(() => {
  globalThis.mschBuiltConfig = [];
  globalThis.mschAdditions = NO_ADDITIONS;
});

/** @internal */
export const lastBuilt = (): Option.Option<FinalConfig> =>
  pipe(Option.fromUndefinedOr(globalThis.mschBuiltConfig), Option.flatMap(Arr.head));
