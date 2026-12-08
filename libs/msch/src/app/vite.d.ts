export type { Fu4Config } from "@r_masseater/fu4/vite";
export type { H56mConfig } from "@r_masseater/h56m/vite";
export type { WismConfig } from "@r_masseater/wism/vite";
export type { Y8Config } from "@r_masseater/y8/vite";

export type { ToolSections } from "@r_masseater/vite-plus-adopt";

/** Size limit written with a unit, such as "200 kB". */
export type InstallSize = `${number} ${"B" | "kB" | "MB"}`;

/**
 * Release limits for a published package: the largest install size and whether it must work for any
 * owner.
 */
export interface PublishSettings {
  readonly installSize: InstallSize;
  readonly anyOwner?: true;
}

/** Rule setting a workspace may add, which only turns a rule on as an error. */
export type AddedRule = "error" | "deny" | readonly ["error" | "deny", ...unknown[]];

/** Lint override for files of one workspace that only adds rules. */
export interface WorkspaceLintOverride {
  readonly files: readonly string[];
  readonly excludeFiles?: readonly string[];
  readonly rules: Readonly<Record<string, AddedRule>>;
}

/** Oxlint additions that apply to one workspace only. */
export interface WorkspaceLintSettings {
  readonly overrides?: readonly WorkspaceLintOverride[];
}

/**
 * Packages allowed for a stated reason, listed directly or added through a named use such as
 * instrumentation.
 */
export interface DependencyAllowance {
  readonly use?: readonly string[];
  readonly dependencies?: readonly string[];
}

/** Comment patterns the repository accepts in source code. */
export interface CommentSettings {
  readonly allow: readonly string[];
}

/**
 * fallow settings needed by one workspace only, such as entry points, ignores and the zones it may
 * import from.
 */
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

/** Block of a vite config that tunes msch for a workspace or the repository. */
export interface MschConfig {
  readonly kind?: "vertical-slice-architecture";
  readonly fallow?: WorkspaceFallowSettings;
  readonly comments?: CommentSettings;
  readonly publish?: PublishSettings;
  readonly lint?: WorkspaceLintSettings;
  readonly devDependencies?: Readonly<Record<string, DependencyAllowance>>;
  readonly dependencies?: Readonly<Record<string, DependencyAllowance>>;
}

declare module "vite" {
  /** Adds the msch block to the vite config type. */
  interface UserConfig {
    readonly msch?: MschConfig;
  }
}
