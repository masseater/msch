import { Option, Record as Rec, String as Str, pipe } from "effect";
import semver from "semver";
import type { ReleaseType } from "semver";

/**
 * Orders the kinds of semver raise so the largest one among several commits wins.
 * @hime5 msch.bump.rank
 */
const RANK = { patch: 0, minor: 1, major: 2 } as const satisfies Partial<
  Record<ReleaseType, number>
>;

/**
 * Kind of semver raise a change calls for: patch, minor or major.
 * @internal
 */
export type Bump = keyof typeof RANK;

/**
 * Matches a Conventional Commit header, capturing its type and the exclamation mark that marks a
 * breaking change.
 * @hime5 msch.bump.header
 */
const HEADER = /^(?<type>[a-z]+)(?:\([^)]*\))?(?<breaking>!)?:/u;

/**
 * Matches the footer line that marks a Conventional Commit as breaking.
 * @hime5 msch.bump.breaking-footer
 */
const BREAKING_FOOTER = /^BREAKING[ -]CHANGE:/mu;

/**
 * Conventional Commit type that adds a feature and so calls for a minor raise.
 * @hime5 msch.bump.feature
 */
const FEATURE = "feat";

/**
 * Lowest major version at which a breaking change raises the major part; below it semver treats the
 * minor part as breaking.
 * @hime5 msch.bump.first-major
 */
const FIRST_MAJOR = 1;

/**
 * Prerelease identifier count of a stable version; prerelease versions are not raised
 * automatically.
 * @hime5 msch.bump.no-prerelease
 */
const NO_PRERELEASE = 0;

/**
 * Reads the type and breaking marker from a commit message's Conventional Commit header, giving
 * none when the header does not match.
 */
const groupsOf = (message: string): Readonly<Record<string, string | undefined>> => {
  const header = HEADER.exec(Str.trim(message));
  return pipe(
    Option.fromNullishOr(header),
    Option.flatMap((found) => Option.fromNullishOr(found.groups)),
    Option.getOrElse((): Readonly<Record<string, string | undefined>> => ({})),
  );
};

/**
 * Decides from a Conventional Commit message whether it calls for a major, minor or patch raise.
 * @internal
 */
export const bumpOf = (message: string): Bump => {
  const groups = groupsOf(message);
  if (
    BREAKING_FOOTER.test(message) ||
    (Rec.has(groups, "breaking") && groups["breaking"] === "!")
  ) {
    return "major";
  }
  if (groups["type"] === FEATURE) {
    return "minor";
  }
  return "patch";
};

/** Picks the larger of two raises. */
const stronger = (held: Bump, bump: Bump): Bump => {
  if (RANK[bump] > RANK[held]) {
    return bump;
  }
  return held;
};

/**
 * Picks the largest raise among a workspace's commits, or nothing when no commit counts.
 * @internal
 */
export const strongestOf = (bumps: readonly Bump[]): Option.Option<Bump> => {
  let strongest = Option.none<Bump>();
  for (const bump of bumps) {
    const held = Option.getOrElse(strongest, () => bump);
    strongest = Option.some(stronger(held, bump));
  }
  return strongest;
};

/**
 * Turns a breaking change on a 0.x version into a minor raise, following the semver rule that the
 * minor part is breaking before 1.0.
 */
const settled = (major: number, bump: Bump): Bump => {
  if (bump === "major" && major < FIRST_MAJOR) {
    return "minor";
  }
  return bump;
};

/**
 * Computes the version after a raise, refusing prerelease versions and text that is not semver.
 * @internal
 */
export const nextVersion = (version: string, bump: Bump): Option.Option<string> =>
  pipe(
    Option.fromNullishOr(semver.parse(version)),
    Option.filter((parsed) => parsed.prerelease.length === NO_PRERELEASE),
    Option.flatMap((parsed) =>
      Option.fromNullishOr(semver.inc(version, settled(parsed.major, bump))),
    ),
  );
