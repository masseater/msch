import { readWorkspaceManifest } from "@r_masseater/node-repo/kestrion/pnpm";
import type { WorkspaceManifest } from "@r_masseater/node-repo/kestrion/pnpm";
import { Effect, Option } from "effect";

/**
 * Reads the pnpm workspace manifest of a repository, or nothing when it is missing or broken.
 * @internal
 */
export const workspaceManifest = (root: string): Effect.Effect<Option.Option<WorkspaceManifest>> =>
  readWorkspaceManifest(root).pipe(Effect.orElseSucceed(() => Option.none()));
