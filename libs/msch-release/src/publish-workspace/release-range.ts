import { Option, pipe } from "effect";
import semver from "semver";

/** @hime5 msch.release-range.stable */
const STABLE = "*";

/** @hime5 msch.release-range.releases */
const RELEASES = ">0.0.0";

/** @internal */
export const isRelease = (version: string): boolean => semver.satisfies(version, RELEASES);

const greatestIn = (published: readonly string[], range: string): Option.Option<string> =>
  Option.fromNullishOr(semver.maxSatisfying(published, range));

/** @internal */
export const raiseBase = (version: string, published: readonly string[]): string => {
  if (semver.valid(version) === null) {
    return version;
  }
  return pipe(
    greatestIn(published, STABLE),
    Option.filter((found) => semver.gt(found, version)),
    Option.getOrElse(() => version),
  );
};

/** @internal */
export const releaseBefore = (
  version: string,
  published: readonly string[],
): Option.Option<string> => {
  if (!isRelease(version)) {
    return Option.none();
  }
  return greatestIn(published, `${RELEASES} <${version}`);
};
