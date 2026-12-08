import { Array as Arr, Option, Order, pipe } from "effect";
import semver from "semver";

const versionOrder = Order.make<string>((left, right) => semver.compare(left, right));

const isVersion = (text: string): boolean =>
  Option.isSome(Option.fromNullishOr(semver.valid(text)));

const isPrerelease = (version: string): boolean =>
  Option.isSome(Option.fromNullishOr(semver.prerelease(version)));

/** @internal */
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
