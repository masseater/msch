import { Array as Arr, Option, Order, pipe } from "effect";
import semver from "semver";

/** Orders version strings by semantic version precedence. */
const versionOrder = Order.make<string>((left, right) => semver.compare(left, right));

/** Tells whether text is a valid semantic version, so tags that are not versions are ignored. */
const isVersion = (text: string): boolean =>
  Option.isSome(Option.fromNullishOr(semver.valid(text)));

/** Tells whether a version carries a prerelease part. */
const isPrerelease = (version: string): boolean =>
  Option.isSome(Option.fromNullishOr(semver.prerelease(version)));

/**
 * Lists the released versions after the reviewed one in ascending order, including prereleases only
 * when the reviewed version is itself one.
 * @internal
 */
export const newerVersions =
  (reviewed: string) =>
  (versions: readonly string[]): readonly string[] => {
    const followsPrereleases = isPrerelease(reviewed);
    return pipe(
      versions,
      Arr.filter(
        (version) =>
          isVersion(version) &&
          semver.gt(version, reviewed) &&
          (followsPrereleases || !isPrerelease(version)),
      ),
      Arr.sortWith((version: string) => version, versionOrder),
    );
  };
