import type { collectWorkspaceSettings } from "@r_masseater/msch-checks/build-workspace-settings";
import type { ownPeers } from "@r_masseater/msch-checks/check-dependencies";
import type { Effect, Option } from "effect";
import type { UserConfig } from "vite-plus";

export type WorkspaceSettings = Effect.Success<ReturnType<typeof collectWorkspaceSettings>>;

/** @hime5 msch.repository-facts.facts */
export interface RepositoryFacts {
  readonly workspace: Option.Option<WorkspaceSettings>;
  readonly peers: Option.Option<Effect.Success<ReturnType<typeof ownPeers>>>;
  readonly usesCargo: boolean;
  readonly run: Option.Option<NonNullable<UserConfig["run"]>>;
}
