import { decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import { Array as Arr, Option, Record as Rec, Schema, String as Str, pipe } from "effect";

/**
 * Offset used when a specifier cannot be found in the manifest text.
 * @hime5 msch.specifiers.start
 */
const START = 0;

/**
 * An object read from a manifest or settings file, with its values unchecked.
 * @internal
 */
export type Fields = Readonly<Record<string, unknown>>;

/** Shape of an object with unchecked values. */
const FieldsSchema = Schema.Record(Schema.String, Schema.Unknown);

/** Reads a value as an object. */
const decodeFields = Schema.decodeUnknownOption(FieldsSchema);

/** Reads a value as a string. */
const decodeString = Schema.decodeUnknownOption(Schema.String);

/**
 * Reads a value as an object, or an empty one when it is not.
 * @internal
 */
export const fieldsOf = (value: unknown): Fields =>
  Option.getOrElse(decodeFields(value), () => ({}));

/**
 * Lists the named catalogs of a pnpm settings file.
 * @internal
 */
export const namedCatalogsOf = (settings: Fields): readonly (readonly [string, unknown])[] =>
  Rec.toEntries(fieldsOf(settings["catalogs"]));

/**
 * A dependency with the version specifier it is declared with.
 * @internal
 */
export interface Specified {
  readonly name: string;
  readonly specifier: string;
}

/**
 * Lists the dependencies a section declares, with their specifiers.
 * @internal
 */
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

/**
 * Escapes a text so it matches literally in a pattern.
 * @internal
 */
export const quoted = (text: string): string =>
  Str.replaceAll(/[$()*+.?[\\\]^{|}]/gu, String.raw`\$&`)(text);

/**
 * Builds the pattern that finds a dependency declaration in manifest text.
 * @internal
 */
export const manifestPattern = ({ name, specifier }: Specified): RegExp =>
  new RegExp(`"${quoted(name)}"\\s*:\\s*"${quoted(specifier)}"`, "u");

/**
 * Finds where a pattern first matches in a source.
 * @internal
 */
export const offsetIn =
  (source: string) =>
  (pattern: RegExp): number =>
    pipe(
      Option.fromNullishOr(pattern.exec(source)),
      Option.map(({ index }) => index),
      Option.getOrElse(() => START),
    );

/**
 * Manifest sections whose specifiers are checked.
 * @hime5 msch.specifiers.sections
 */
const SECTIONS = ["dependencies", "devDependencies", "optionalDependencies"] as const;

/**
 * Lists every dependency a manifest declares, with its specifier.
 * @internal
 */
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
