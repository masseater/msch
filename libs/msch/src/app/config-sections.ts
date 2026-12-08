import { Array as Arr, Option, Predicate, pipe } from "effect";

export interface Weakening {
  readonly anchor: string;
  readonly message: string;
}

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

export interface Expectations {
  readonly enabledRules: ReadonlySet<string>;
  readonly gitHooks: Readonly<Record<string, readonly string[]>>;
  readonly built: Option.Option<FinalConfig>;
}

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
