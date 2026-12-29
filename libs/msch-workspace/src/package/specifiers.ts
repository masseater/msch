import { DEPENDENCY_SECTION } from "@r_masseater/glossary";
import type { namesIn } from "@r_masseater/pnpm-files";
import { decodePackageJson } from "@r_masseater/pnpm-files/npm";
import { Array as Arr, Option, Predicate, Record as Rec, Schema, pipe } from "effect";
import { isPair, isScalar, parseDocument, visit } from "yaml";

type DependencySection = Parameters<typeof namesIn>[1][number];

/** @hime5 msch.specifiers.start */
const START = 0;

/**
 * @hime5 msch.specifiers.fields
 * @internal
 */
export type Fields = Readonly<Record<string, unknown>>;

/** @hime5 msch.specifiers.fields-schema */
const FieldsSchema = Schema.Record(Schema.String, Schema.Unknown);

const decodeFields = Schema.decodeUnknownOption(FieldsSchema);

const decodeString = Schema.decodeUnknownOption(Schema.String);

/** @internal */
export const fieldsOf = (value: unknown): Fields =>
  Option.getOrElse(decodeFields(value), () => ({}));

/** @internal */
export const namedCatalogsOf = (settings: Fields): readonly (readonly [string, unknown])[] =>
  Rec.toEntries(fieldsOf(settings["catalogs"]));

/**
 * @hime5 msch.specifiers.specified
 * @internal
 */
export interface Specified {
  readonly name: string;
  readonly specifier: string;
}

/** @internal */
export const specifiedIn = (held: unknown): readonly Specified[] =>
  pipe(
    fieldsOf(held),
    Rec.toEntries,
    Arr.flatMap(([name, value]) =>
      pipe(
        decodeString(value),
        Option.map((specifier) => ({ name, specifier })),
        Option.toArray,
      ),
    ),
  );

/** @hime5 msch.specifiers.parent-pair-depth */
const PARENT_PAIR_DEPTH = 2;

/** @hime5 msch.specifiers.top-level-section-depth */
const TOP_LEVEL_SECTION_DEPTH = 4;

const isInSection = (
  path: readonly unknown[],
  section: Option.Option<DependencySection>,
): boolean =>
  Option.match(section, {
    onNone: () => true,
    onSome: (name) => {
      if (path.length !== TOP_LEVEL_SECTION_DEPTH) {
        return false;
      }
      const parent = path.at(-PARENT_PAIR_DEPTH);
      return isPair(parent) && isScalar(parent.key) && parent.key.value === name;
    },
  });

const firstPairOffset = (
  source: string,
  matches: (key: string, value: unknown) => boolean,
  section: Option.Option<DependencySection> = Option.none(),
): number => {
  const document = parseDocument(source);
  let found = Option.none<number>();
  visit(document, {
    Pair: (_key, pair, path) => {
      if (Option.isSome(found) || !isScalar(pair.key) || !isScalar(pair.value)) {
        return;
      }
      if (
        Predicate.isString(pair.key.value) &&
        matches(pair.key.value, pair.value.value) &&
        isInSection(path, section)
      ) {
        const { range } = pair.key;
        found = pipe(
          Option.fromNullishOr(range),
          Option.map(([offset]) => offset),
        );
      }
    },
  });
  return Option.getOrElse(found, () => START);
};

/** @internal */
export const manifestOffsetIn =
  (source: string, section: Option.Option<DependencySection> = Option.none()) =>
  ({ name, specifier }: Specified): number =>
    firstPairOffset(source, (key, value) => key === name && value === specifier, section);

/** @internal */
export const entryOffsetIn =
  (source: string, section: Option.Option<DependencySection> = Option.none()) =>
  (name: string): number =>
    firstPairOffset(source, (key) => key === name, section);

const SECTIONS = [
  DEPENDENCY_SECTION.dependencies,
  DEPENDENCY_SECTION.devDependencies,
  DEPENDENCY_SECTION.optionalDependencies,
] as const;

/** @internal */
export const manifestSpecifiers = (
  source: string,
  sections: readonly DependencySection[] = SECTIONS,
): readonly Specified[] =>
  pipe(
    decodePackageJson(source),
    Option.map((manifest) =>
      pipe(
        sections,
        Arr.flatMap((section) => specifiedIn(manifest[section])),
      ),
    ),
    Option.getOrElse((): readonly Specified[] => []),
  );
