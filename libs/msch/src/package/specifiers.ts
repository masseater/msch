import { DEPENDENCY_SECTION } from "@r_masseater/node-repo/kestrion";
import { decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import { Array as Arr, Option, Record as Rec, Schema, String as Str, pipe } from "effect";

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

/** @internal */
export const quoted = (text: string): string =>
  Str.replaceAll(/[$()*+.?[\\\]^{|}]/gu, String.raw`\$&`)(text);

/** @internal */
export const manifestPattern = ({ name, specifier }: Specified): RegExp =>
  new RegExp(`"${quoted(name)}"\\s*:\\s*"${quoted(specifier)}"`, "u");

/** @internal */
export const offsetIn =
  (source: string) =>
  (pattern: RegExp): number =>
    pipe(
      Option.fromNullishOr(pattern.exec(source)),
      Option.map(({ index }) => index),
      Option.getOrElse(() => START),
    );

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
