export type { Fu4Config } from "@r_masseater/fu4/vite";
export type { H56mConfig } from "@r_masseater/h56m/vite";
export type { WismConfig } from "@r_masseater/wism/vite";
export type { Y8Config } from "@r_masseater/y8/vite";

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

export type CommentPlace = "value-const" | "underived-type" | "export";

export interface CommentPlacement {
  readonly files: readonly string[];
  readonly above?: CommentPlace | undefined;
  readonly after?: string | undefined;
  readonly within?: readonly string[] | undefined;
}

export type CommentAllowance =
  | (CommentPlacement & {
      readonly tag: string;
      readonly value?: "id" | "text" | readonly string[] | undefined;
    })
  | (CommentPlacement & { readonly text: string })
  | (CommentPlacement & { readonly field: string })
  | (CommentPlacement & { readonly version: true })
  | { readonly files: readonly string[]; readonly hashbang: true };

export interface CommentSettings {
  readonly allow: readonly CommentAllowance[];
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
  readonly oracles?: true;
  readonly fallow?: WorkspaceFallowSettings;
  readonly publish?: PublishSettings;
  readonly lint?: WorkspaceLintSettings;
  readonly devDependencies?: Readonly<Record<string, DependencyAllowance>>;
  readonly dependencies?: Readonly<Record<string, DependencyAllowance>>;
}

declare module "vite" {
  interface UserConfig {
    readonly msch?: MschConfig;
    readonly comments?: CommentSettings;
  }
}
