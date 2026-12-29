import { readWorkspaceManifest } from "@r_masseater/pnpm-files/pnpm";
import { Effect, Option } from "effect";

type WorkspaceManifest = Option.Option.Value<
  Effect.Success<ReturnType<typeof readWorkspaceManifest>>
>;

/** @internal */
export const workspaceManifest = (root: string): Effect.Effect<Option.Option<WorkspaceManifest>> =>
  readWorkspaceManifest(root).pipe(Effect.orElseSucceed(() => Option.none()));
