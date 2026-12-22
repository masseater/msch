import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect, Option } from "effect";

import { cargoInputs } from "#/derive-cargo-inputs/index.ts";

import type { CargoInputs } from "./repository-tasks.ts";

/** @hime5 msch.derived-cargo.cargo-manifest */
const CARGO_MANIFEST = "Cargo.toml";

/** @internal */
export const derivedCargo = Effect.fn(function* derivedCargo(root: string) {
  const files = yield* RepositoryFiles;
  const present = yield* files.exists(files.join(root, CARGO_MANIFEST));
  if (!present) {
    return Option.none<CargoInputs>();
  }
  const inputs = yield* Effect.promise(() => cargoInputs({ directory: root }));
  return Option.some(inputs);
});
