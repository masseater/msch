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
}

export interface DependencyRules {
  readonly banned?: Readonly<Record<string, readonly string[]>>;
  readonly exactDependencies?: Readonly<Record<string, readonly string[]>>;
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
  readonly oracles?: true;
  readonly fallow?: WorkspaceFallowSettings;
  readonly publish?: PublishSettings;
  readonly lint?: WorkspaceLintSettings;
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
