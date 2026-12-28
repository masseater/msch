import { Option, Record as Rec, String as Str, pipe } from "effect";
import semver from "semver";
import type { ReleaseType } from "semver";

/** @hime5 msch.bump.rank */
const RANK = { patch: 0, minor: 1, major: 2 } as const satisfies Partial<
  Record<ReleaseType, number>
>;

/** @internal */
export type Bump = keyof typeof RANK;

/** @hime5 msch.bump.header */
const HEADER = /^(?<type>[a-z]+)(?:\([^)]*\))?(?<breaking>!)?:/u;

/** @hime5 msch.bump.breaking-footer */
const BREAKING_FOOTER = /^BREAKING[ -]CHANGE:/mu;

/** @hime5 msch.bump.feature */
const FEATURE = "feat";

/** @hime5 msch.bump.first-major */
const FIRST_MAJOR = 1;

/** @hime5 msch.bump.no-prerelease */
const NO_PRERELEASE = 0;

/** @hime5 msch.bump.stable */
const STABLE = "*";

/** @hime5 msch.bump.releases */
const RELEASES = ">0.0.0";

const groupsOf = (message: string): Readonly<Record<string, string | undefined>> => {
  const header = HEADER.exec(Str.trim(message));
  return pipe(
    Option.fromNullishOr(header),
    Option.flatMap((found) => Option.fromNullishOr(found.groups)),
    Option.getOrElse((): Readonly<Record<string, string | undefined>> => ({})),
  );
};

/** @internal */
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

const stronger = (held: Bump, bump: Bump): Bump => {
  if (RANK[bump] > RANK[held]) {
    return bump;
  }
  return held;
};

/** @internal */
export const strongestOf = (bumps: readonly Bump[]): Option.Option<Bump> => {
  let strongest = Option.none<Bump>();
  for (const bump of bumps) {
    const held = Option.getOrElse(strongest, () => bump);
    strongest = Option.some(stronger(held, bump));
  }
  return strongest;
};

const settled = (major: number, bump: Bump): Bump => {
  if (bump === "major" && major < FIRST_MAJOR) {
    return "minor";
  }
  return bump;
};

/** @internal */
export const nextVersion = (version: string, bump: Bump): Option.Option<string> =>
  pipe(
    Option.fromNullishOr(semver.parse(version)),
    Option.filter((parsed) => parsed.prerelease.length === NO_PRERELEASE),
    Option.flatMap((parsed) =>
      Option.fromNullishOr(semver.inc(version, settled(parsed.major, bump))),
    ),
  );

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
