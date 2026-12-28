import type { repeatsOf } from "@r_masseater/msch-oxlint/define-lint-preset";
import { Array as Arr, Option, Predicate, pipe } from "effect";

type FallowRepeat = ReturnType<typeof repeatsOf>[number];

/** @hime5 msch.config-sections.weakening */
export interface Weakening {
  readonly anchor: string;
  readonly message: string;
}

/** @hime5 msch.config-sections.final-config */
export interface FinalConfig {
  readonly lint?: unknown;
  readonly textlint?: unknown;
  readonly y8?: unknown;
  readonly run?: unknown;
  readonly h56m?: unknown;
  readonly hime5?: unknown;
  readonly attw?: unknown;
  readonly commitlint?: unknown;
  readonly fu4?: unknown;
  readonly staged?: unknown;
  readonly fmt?: unknown;
  readonly gitHooks?: unknown;
  readonly wism?: unknown;
  readonly dependencyRules?: unknown;
  readonly test?: unknown;
}

/** @hime5 msch.config-sections.expectations */
export interface Expectations {
  readonly lintOverrides: readonly unknown[];
  readonly gitHooks: Readonly<Record<string, readonly string[]>>;
  readonly built: Option.Option<FinalConfig>;
  readonly fallowRepeats: readonly FallowRepeat[];
}

/** @hime5 msch.config-sections.section */
export type Section = Readonly<Record<string, unknown>>;

const isList = (value: unknown): value is readonly unknown[] => Arr.isArray(value);

const isSection = (value: unknown): value is Section =>
  Predicate.isObject(value) && !Arr.isArray(value);

export const sectionOf = (value: unknown): Section =>
  pipe(
    Option.some(value),
    Option.filter(isSection),
    Option.getOrElse((): Section => ({})),
  );

export const listOf = (value: unknown): readonly unknown[] =>
  pipe(
    Option.some(value),
    Option.filter(isList),
    Option.getOrElse((): readonly unknown[] => []),
  );
