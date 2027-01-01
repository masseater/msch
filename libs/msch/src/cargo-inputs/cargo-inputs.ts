import { cargoInputs as workspaceCargoInputs } from "@r_masseater/msch-workspace/derive-cargo-inputs";
import type { derivationReads } from "@r_masseater/msch-workspace/derive-cargo-inputs";
import { nodeRepositoryFiles } from "@r_masseater/repo-kit/node-repository-files";
import { Effect, flow } from "effect";

/** @hime5 msch.cargo-inputs.public-options */
interface CargoInputOptions {
  readonly directory: string;
  readonly extras?: readonly string[];
}

export const cargoInputs: (
  options: CargoInputOptions,
) => Promise<ReturnType<typeof derivationReads>> = flow(
  workspaceCargoInputs,
  Effect.provide(nodeRepositoryFiles),
  Effect.runPromise,
);
