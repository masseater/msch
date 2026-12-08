import { Array as Arr, String as Str, pipe } from "effect";

/** @hime5 msch.package-name.scope Starts the name of a scoped package. */
const SCOPE = "@";

/** @hime5 msch.package-name.separator Separates the scope, name and subpath of an import. */
const SEPARATOR = "/";

/** @hime5 msch.package-name.scoped-segments A scoped package name spans the scope and the name. */
const SCOPED_SEGMENTS = 2;

/** @hime5 msch.package-name.plain-segments An unscoped package name is one segment. */
const PLAIN_SEGMENTS = 1;

const segmentCount = (specifier: string): number => {
  if (Str.startsWith(SCOPE)(specifier)) {
    return SCOPED_SEGMENTS;
  }
  return PLAIN_SEGMENTS;
};

export const packageNameOf = (specifier: string): string =>
  pipe(Str.split(specifier, SEPARATOR), Arr.take(segmentCount(specifier)), Arr.join(SEPARATOR));
