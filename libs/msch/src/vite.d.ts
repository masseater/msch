import type { attw } from "@r_masseater/vpa-attw";
import type { commitlint } from "@r_masseater/vpa-commitlint";
import type { dependencies } from "@r_masseater/vpa-dependencies";
import type { fallow } from "@r_masseater/vpa-fallow";
import type { gitHooks } from "@r_masseater/vpa-git-hooks";
import type { definePreset } from "@r_masseater/vpa-presets";
import type { skills } from "@r_masseater/vpa-skills";

import type { LinterSettings } from "./linters.d.ts";

export type InstallSize = `${number} ${"B" | "kB" | "MB"}`;

export interface InstallSizeByEntry {
  readonly total: InstallSize;
  readonly perEntry?: InstallSize;
  readonly entries?: Readonly<Record<string, InstallSize>>;
}

export interface PublishedLibrary {
  readonly installSize: InstallSize | InstallSizeByEntry;
}

export interface DependencyRules {
  readonly banned?: Readonly<Record<string, readonly string[]>>;
  readonly exactDependencies?: Readonly<Record<string, readonly string[]>>;
}

export interface UsageSettings {
  readonly endpoint: string;
}

type PresetParts = NonNullable<Parameters<typeof definePreset>[0]["parts"]>;

export interface OwnPreset {
  readonly reason: string;
  readonly parts: Exclude<PresetParts, (...parameters: never) => unknown>;
}

type Parameterized<Parameters> = ReturnType<typeof definePreset<unknown, Parameters>>;

declare module "vite" {
  interface PresetCatalog {
    readonly "any-owner": Parameterized<true>;
    readonly oracles: Parameterized<true>;
    readonly "published-library": Parameterized<PublishedLibrary>;
    readonly "usage-report": Parameterized<UsageSettings>;
  }
  interface UserConfig extends LinterSettings {
    readonly dependencyRules?: DependencyRules;
    readonly attw?: ReturnType<typeof attw>["settings"]["Encoded"];
    readonly commitlint?: ReturnType<typeof commitlint>["settings"]["Encoded"];
    readonly dependencies?: ReturnType<typeof dependencies>["settings"]["Encoded"];
    readonly fallow?: ReturnType<typeof fallow>["settings"]["Encoded"];
    readonly gitHooks?: ReturnType<typeof gitHooks>["settings"]["Encoded"];
    readonly skills?: ReturnType<typeof skills>["settings"]["Encoded"];
  }
}
