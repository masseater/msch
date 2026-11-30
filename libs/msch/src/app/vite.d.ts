import type { Fu4Config } from "@r_masseater/fu4";
import type { H56mConfig } from "@r_masseater/h56m";
import type { WismConfig } from "@r_masseater/wism";
import type { Y8Config } from "@r_masseater/y8";
import type { OxlintOverride } from "vite-plus/lint";

export type { ToolSections } from "@r_masseater/vite-plus-adopt";

export type InstallSize = `${number} ${"B" | "kB" | "MB"}`;

export interface PublishSettings {
  readonly installSize: InstallSize;
}

export interface WorkspaceLintOverride {
  readonly files: readonly string[];
  readonly excludeFiles?: readonly string[];
  readonly rules?: OxlintOverride["rules"];
  readonly use?: readonly string[];
}

export interface WorkspaceLintSettings {
  readonly ignorePatterns?: readonly string[];
  readonly overrides?: readonly WorkspaceLintOverride[];
}

export interface DependencyAllowance {
  readonly use?: readonly string[];
  readonly dependencies?: readonly string[];
}

export interface CommentSettings {
  readonly allow: readonly string[];
}

export interface PackageSettings {
  readonly scope?: `@${string}`;
  readonly registry?: string;
}

export interface InstallSettings {
  readonly registry?: string;
}

export interface MarketplaceSettings {
  readonly name: string;
  readonly repository: string;
  readonly plugins: readonly string[];
}

export interface SkillSourceSettings {
  readonly repository: string;
  readonly root: string;
}

export interface AgentSettings {
  readonly marketplace?: MarketplaceSettings;
  readonly skills?: SkillSourceSettings | "marketplace";
}

export interface BrokerSettings {
  readonly url: string;
  readonly audience: string;
}

export interface MschConfig {
  readonly packages?: PackageSettings;
  readonly installs?: InstallSettings;
  readonly agents?: AgentSettings;
  readonly broker?: BrokerSettings | false;
  readonly comments?: CommentSettings;
  readonly publish?: PublishSettings;
  readonly lint?: WorkspaceLintSettings;
  readonly devDependencies?: Readonly<Record<string, DependencyAllowance>>;
  readonly dependencies?: Readonly<Record<string, DependencyAllowance>>;
  readonly workspaceAgentsMd?: true;
}

declare module "vite" {
  interface UserConfig {
    readonly msch?: MschConfig;
    readonly fu4?: Fu4Config;
    readonly h56m?: H56mConfig;
    readonly wism?: WismConfig;
    readonly y8?: Y8Config;
  }
}
