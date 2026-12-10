import { DEPENDENCY_SECTION } from "@r_masseater/node-repo/kestrion";
import { decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import { Array as Arr, Option, Record as Rec, Schema, pipe } from "effect";
import { isScalar, parseDocument, visit } from "yaml";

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

const firstPairOffset = (
  source: string,
  matches: (key: string, value: unknown) => boolean,
): number => {
  const document = parseDocument(source);
  let found = Option.none<number>();
  visit(document, {
    Pair: (_key, pair) => {
      if (Option.isSome(found) || !isScalar(pair.key) || !isScalar(pair.value)) {
        return;
      }
      if (typeof pair.key.value === "string" && matches(pair.key.value, pair.value.value)) {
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
  (source: string) =>
  ({ name, specifier }: Specified): number =>
    firstPairOffset(source, (key, value) => key === name && value === specifier);

/** @internal */
export const entryOffsetIn =
  (source: string) =>
  (name: string): number =>
    firstPairOffset(source, (key) => key === name);

const SECTIONS = [
  DEPENDENCY_SECTION.dependencies,
  DEPENDENCY_SECTION.devDependencies,
  DEPENDENCY_SECTION.optionalDependencies,
] as const;

/** @internal */
export const manifestSpecifiers = (source: string): readonly Specified[] =>
  pipe(
    decodePackageJson(source),
    Option.map((manifest) =>
      pipe(
        SECTIONS,
        Arr.flatMap((section) => specifiedIn(manifest[section])),
      ),
    ),
    Option.getOrElse((): readonly Specified[] => []),
  );
