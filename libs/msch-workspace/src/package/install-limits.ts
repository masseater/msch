import { Array as Arr, Option, Record as Rec, Schema, pipe } from "effect";

/** @hime5 msch.published.byte */
const BYTE = 1;

/** @hime5 msch.published.kilobyte */
const KILOBYTE = 1000;

/** @hime5 msch.published.megabyte */
const MEGABYTE = 1_000_000;

/** @hime5 msch.published.unit-bytes */
const UNIT_BYTES = [
  ["B", BYTE],
  ["kB", KILOBYTE],
  ["MB", MEGABYTE],
] as const;

/** @hime5 msch.published.size-text */
const SizeText = Schema.TemplateLiteralParser([
  Schema.Finite,
  " ",
  Schema.Literals(["B", "kB", "MB"]),
]);

/** @hime5 msch.install-limits.size-by-entry */
const SizeByEntry = Schema.Struct({
  total: SizeText,
  perEntry: Schema.optionalKey(SizeText),
  entries: Schema.optionalKey(Schema.Record(Schema.String, SizeText)),
});

/** @hime5 msch.install-limits.install-size */
export const InstallSize = Schema.Union([SizeText, SizeByEntry]);

/** @hime5 msch.install-limits.limit */
export interface InstallLimit {
  readonly text: string;
  readonly bytes: number;
}

/** @hime5 msch.install-limits.limits */
export interface InstallLimits {
  readonly total: InstallLimit;
  readonly perEntry: Option.Option<InstallLimit>;
  readonly entries: Readonly<Record<string, InstallLimit>>;
}

const bytesPer = (unit: string): number =>
  pipe(
    UNIT_BYTES,
    Arr.findFirst(([name]) => name === unit),
    Option.map(([, bytes]) => bytes),
    Option.getOrElse(() => Number.NaN),
  );

const limitOf = ([amount, , unit]: typeof SizeText.Type): InstallLimit => ({
  text: `${amount} ${unit}`,
  bytes: amount * bytesPer(unit),
});

export const limitsOf = (size: typeof InstallSize.Type): InstallLimits => {
  if (!("total" in size)) {
    return { total: limitOf(size), perEntry: Option.none(), entries: {} };
  }
  return {
    total: limitOf(size.total),
    perEntry: pipe(Option.fromUndefinedOr(size.perEntry), Option.map(limitOf)),
    entries: pipe(size.entries ?? {}, Rec.map(limitOf)),
  };
};
