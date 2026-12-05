import type { Fu4Config } from "@r_masseater/fu4";
import type { H56mConfig } from "@r_masseater/h56m";
import type { WismConfig } from "@r_masseater/wism";
import type { Y8Config } from "@r_masseater/y8";

export type { ToolSections } from "@r_masseater/vite-plus-adopt";

export type InstallSize = `${number} ${"B" | "kB" | "MB"}`;

export interface PublishSettings {
  readonly installSize: InstallSize;
  readonly anyOwner?: true;
}

export type AddedRule = "error" | "deny" | readonly ["error" | "deny", ...unknown[]];

export interface WorkspaceLintOverride {
  readonly files: readonly string[];
  readonly excludeFiles?: readonly string[];
  readonly rules: Readonly<Record<string, AddedRule>>;
}

export interface WorkspaceLintSettings {
  readonly overrides?: readonly WorkspaceLintOverride[];
}

export interface DependencyAllowance {
  readonly use?: readonly string[];
  readonly dependencies?: readonly string[];
}

export interface CommentSettings {
  readonly allow: readonly string[];
}

export interface TextSettings {
  readonly use: readonly "zenn"[];
}

export interface WorkspaceFallowSettings {
  readonly entry?: readonly string[];
  readonly dynamicallyLoaded?: readonly string[];
  readonly ignorePatterns?: readonly string[];
  readonly ignoreDependencies?: readonly string[];
  readonly ignoreExports?: readonly {
    readonly file: string;
    readonly exports: readonly string[];
  }[];
  readonly allowImports?: readonly string[];
}

export interface MschConfig {
  readonly fallow?: WorkspaceFallowSettings;
  readonly text?: TextSettings;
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
