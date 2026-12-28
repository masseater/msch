import { nodeRepositoryFiles } from "@r_masseater/repo-kit/node-repository-files";
import { Effect } from "effect";

import { collectWorkspaceSettings } from "./workspace-settings.ts";
import type { SettingsOptions, WorkspaceSettings } from "./workspace-settings.ts";

export const workspaceSettings = (options: SettingsOptions): Promise<WorkspaceSettings> =>
  Effect.runPromise(collectWorkspaceSettings(options).pipe(Effect.provide(nodeRepositoryFiles)));
