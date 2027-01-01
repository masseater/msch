import { CARGO_TOML_FILE } from "@r_masseater/msch-vocabulary";
import { cargoInputs } from "@r_masseater/msch-workspace/derive-cargo-inputs";
import { crateWorkspaces } from "@r_masseater/msch-workspace/workspace";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect, Option } from "effect";

import type { CargoOptions } from "#/repository-tasks/index.ts";

/** @hime5 msch.derived-cargo.cargo-manifest */
const CARGO_MANIFEST = CARGO_TOML_FILE;

/** @internal */
export const derivedCargo = Effect.fn(function* derivedCargo(root: string) {
  const files = yield* RepositoryFiles;
  const present = yield* files.exists(files.join(root, CARGO_MANIFEST));
  if (!present) {
    return Option.none<CargoOptions>();
  }
  const inputs = yield* cargoInputs({ directory: root });
  const untested = yield* crateWorkspaces(root);
  return Option.some<CargoOptions>({ inputs, untested });
});
