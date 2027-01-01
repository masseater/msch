import { cargoInputs as workspaceCargoInputs } from "@r_masseater/msch-workspace/derive-cargo-inputs";
import { nodeRepositoryFiles } from "@r_masseater/repo-kit/node-repository-files";
import { Effect, flow } from "effect";

export const cargoInputs: (
  options: Parameters<typeof workspaceCargoInputs>[0],
) => Promise<Effect.Success<ReturnType<typeof workspaceCargoInputs>>> = flow(
  workspaceCargoInputs,
  Effect.provide(nodeRepositoryFiles),
  Effect.runPromise,
);
