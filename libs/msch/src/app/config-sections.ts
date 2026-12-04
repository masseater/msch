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

export interface ExpectedText {
  readonly ignores: readonly string[];
  readonly builtRuleNames: readonly string[];
}

export interface ExpectedMarkdown {
  readonly ignores: readonly string[];
  readonly rules: Readonly<Record<string, unknown>>;
}

export interface Expectations {
  readonly enabledRules: ReadonlySet<string>;
  readonly text: ExpectedText;
  readonly markdown: ExpectedMarkdown;
  readonly tasks: Readonly<Record<string, unknown>>;
  readonly verifyTasks: readonly string[];
  readonly ciTasks: readonly string[];
  readonly secrets: unknown;
  readonly fixed: Readonly<Record<FixedSection, unknown>>;
  readonly gitHooks: Readonly<Record<string, readonly string[]>>;
}

export type FixedSection = "commitlint" | "fu4" | "staged" | "fmt";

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
