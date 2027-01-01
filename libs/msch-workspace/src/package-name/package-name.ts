import { unscopedNameOf } from "@r_masseater/pnpm-files";
import { Array as Arr, String as Str, pipe } from "effect";

/** @hime5 msch.package-name.scope */
const SCOPE = "@";

/** @hime5 msch.package-name.separator */
const SEPARATOR = "/";

/** @hime5 msch.package-name.scoped-segments */
const SCOPED_SEGMENTS = 2;

/** @hime5 msch.package-name.plain-segments */
const PLAIN_SEGMENTS = 1;

const segmentCount = (specifier: string): number => {
  if (Str.startsWith(SCOPE)(specifier)) {
    return SCOPED_SEGMENTS;
  }
  return PLAIN_SEGMENTS;
};

export const packageNameOf = (specifier: string): string =>
  pipe(Str.split(specifier, SEPARATOR), Arr.take(segmentCount(specifier)), Arr.join(SEPARATOR));

/** @internal */
export const releaseTagOf = (name: string, version: string): string =>
  `${unscopedNameOf(name)}-v${version}`;
