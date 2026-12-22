import type { problemAtPosition } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Option, String as Str, pipe } from "effect";
import semver from "semver";

type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.node-minimum.rule */
export const RULE: RuleName = "node-version";

/** @hime5 msch.node-minimum.minimum */
export const MINIMUM = 26;

/** @hime5 msch.node-minimum.supported */
export const SUPPORTED = `Node.js ${String(MINIMUM)} or later is the only supported runtime.`;

/** @hime5 msch.node-minimum.alternative-separator */
const SEPARATOR = " ";

export const isOld = (major: number): boolean => major < MINIMUM;

const minimumOf = (range: semver.Range | string): Option.Option<semver.SemVer> =>
  pipe(
    Option.liftThrowable((wanted: semver.Range | string) => semver.minVersion(wanted))(range),
    Option.flatMap(Option.fromNullishOr),
  );

export const pinnedMajor = (version: string): Option.Option<number> =>
  pipe(
    Option.liftPredicate(Str.trim(version), Str.isNonEmpty),
    Option.flatMap(minimumOf),
    Option.map(({ major }) => major),
  );

const alternativeRange = (comparators: readonly semver.Comparator[]): semver.Range => {
  const values = pipe(
    comparators,
    Arr.map(({ value }) => value),
  );
  return new semver.Range(Arr.join(values, SEPARATOR));
};

const alternativeIsOld = (comparators: readonly semver.Comparator[]): boolean =>
  pipe(
    minimumOf(alternativeRange(comparators)),
    Option.match({ onNone: () => true, onSome: ({ major }) => isOld(major) }),
  );

export const admitsOld = (range: string): boolean =>
  pipe(
    Option.liftThrowable(() => new semver.Range(range))(),
    Option.match({
      onNone: () => true,
      onSome: ({ set }) => pipe(set, Arr.some(alternativeIsOld)),
    }),
  );
