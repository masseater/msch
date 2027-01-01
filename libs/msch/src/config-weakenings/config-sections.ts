import type { Option } from "effect";

/** @hime5 msch.config-sections.weakening */
export interface Weakening {
  readonly anchor: string;
  readonly message: string;
}

/** @hime5 msch.config-sections.final-config */
export interface FinalConfig {
  readonly lint?: unknown;
  readonly textlint?: unknown;
  readonly run?: unknown;
  readonly gitHooks?: unknown;
  readonly test?: unknown;
}

/** @hime5 msch.config-sections.repeat */
export interface Repeat {
  readonly anchor: string;
  readonly path: string;
  readonly value: unknown;
}

/** @hime5 msch.config-sections.expectations */
export interface Expectations {
  readonly lintOverrides: readonly unknown[];
  readonly gitHooks: Readonly<Record<string, readonly string[]>>;
  readonly built: Option.Option<FinalConfig>;
  readonly refused: readonly Weakening[];
  readonly repeats: readonly Repeat[];
  readonly sections: readonly string[];
}

/** @hime5 msch.config-sections.section */
export type Section = Readonly<Record<string, unknown>>;
