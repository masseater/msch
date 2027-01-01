import type { DEPENDENCY_SECTIONS } from "@r_masseater/glossary";
import type { attw } from "@r_masseater/vpa-attw";
import type { commitlint } from "@r_masseater/vpa-commitlint";
import type { dependencies } from "@r_masseater/vpa-dependencies";
import type { fallow } from "@r_masseater/vpa-fallow";
import type { gitHooks } from "@r_masseater/vpa-git-hooks";
import type { skills } from "@r_masseater/vpa-skills";

import type { LinterSettings } from "./linters.d.ts";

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
  readonly impure?: Readonly<Record<string, readonly string[]>>;
}

export interface DependencyAllowance {
  readonly use?: readonly string[];
  readonly dependencies?: readonly string[];
}

export interface AllowedDependencies {
  readonly workspaces: readonly string[];
  readonly dependencies: readonly string[];
  readonly fields?: readonly (typeof DEPENDENCY_SECTIONS)[number][];
}

export interface DependencyRules {
  readonly allowed?: Readonly<Record<string, AllowedDependencies>>;
  readonly banned?: Readonly<Record<string, readonly string[]>>;
  readonly exactDependencies?: Readonly<Record<string, readonly string[]>>;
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

export interface UsageSettings {
  readonly endpoint: string;
}

export interface MschConfig {
  readonly usage?: UsageSettings;
  readonly workspaceGroups?: readonly string[];
  readonly comments?: CommentSettings;
  readonly oracles?: true;
  readonly fallow?: WorkspaceFallowSettings;
  readonly publish?: PublishSettings;
  readonly lint?: WorkspaceLintSettings;
  readonly devDependencies?: Readonly<Record<string, DependencyAllowance>>;
  readonly dependencies?: Readonly<Record<string, DependencyAllowance>>;
}

declare module "vite" {
  interface UserConfig extends LinterSettings {
    readonly msch?: MschConfig;
    readonly dependencyRules?: DependencyRules;
    readonly attw?: ReturnType<typeof attw>["settings"]["Encoded"];
    readonly commitlint?: ReturnType<typeof commitlint>["settings"]["Encoded"];
    readonly dependencies?: ReturnType<typeof dependencies>["settings"]["Encoded"];
    readonly fallow?: ReturnType<typeof fallow>["settings"]["Encoded"];
    readonly gitHooks?: ReturnType<typeof gitHooks>["settings"]["Encoded"];
    readonly skills?: ReturnType<typeof skills>["settings"]["Encoded"];
  }
}
