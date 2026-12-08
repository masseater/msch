import { Array as Arr, Option, Predicate, pipe } from "effect";

/** A spot in a config that relaxes a required check, with the reason it is reported. */
export interface Weakening {
  readonly anchor: string;
  readonly message: string;
}

/** The sections of a built Vite+ config that msch checks, each read as unknown. */
export interface FinalConfig {
  readonly lint?: unknown;
  readonly textlint?: unknown;
  readonly y8?: unknown;
  readonly run?: unknown;
  readonly h56m?: unknown;
  readonly commitlint?: unknown;
  readonly fu4?: unknown;
  readonly staged?: unknown;
  readonly fmt?: unknown;
  readonly gitHooks?: unknown;
  readonly wism?: unknown;
  readonly dependencyRules?: unknown;
  readonly test?: unknown;
}

/**
 * What the checks compare a repository's config against: rules that must be on, required git hooks
 * and the config msch built.
 */
export interface Expectations {
  readonly enabledRules: ReadonlySet<string>;
  readonly gitHooks: Readonly<Record<string, readonly string[]>>;
  readonly built: Option.Option<FinalConfig>;
}

/** A config section read as a record of unknown values. */
export type Section = Readonly<Record<string, unknown>>;

/** Tells whether a config value is an array. */
const isList = (value: unknown): value is readonly unknown[] => Arr.isArray(value);

/** Tells whether a config value is a plain object rather than an array. */
const isSection = (value: unknown): value is Section =>
  Predicate.isObject(value) && !Arr.isArray(value);

/** Reads a config value as a section, falling back to an empty one. */
export const sectionOf = (value: unknown): Section =>
  pipe(
    Option.some(value),
    Option.filter(isSection),
    Option.getOrElse((): Section => ({})),
  );

/** Reads a config value as a list, falling back to an empty one. */
export const listOf = (value: unknown): readonly unknown[] =>
  pipe(
    Option.some(value),
    Option.filter(isList),
    Option.getOrElse((): readonly unknown[] => []),
  );
