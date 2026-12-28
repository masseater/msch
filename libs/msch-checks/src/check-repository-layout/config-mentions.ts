import { CARGO_TOML_FILE } from "@r_masseater/msch-vocabulary";
import { baseName } from "@r_masseater/quinvaro";
import { Effect } from "effect";

import { cargoMentions } from "./cargo-paths.ts";
import { tsconfigMentions } from "./tsconfig-paths.ts";

/** @internal */
export const isCargoManifest = (file: string): boolean => baseName(file) === CARGO_TOML_FILE;

/** @internal */
export const mentionsIn = Effect.fn(function* mentionsIn(file: string, source: string) {
  if (isCargoManifest(file)) {
    return cargoMentions(source);
  }
  return yield* tsconfigMentions(file, source);
});
