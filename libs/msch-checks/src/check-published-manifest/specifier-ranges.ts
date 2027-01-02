import { SPECIFIER_PROTOCOL } from "@r_masseater/msch-vocabulary";
import { Boolean as Bool, Option, String as Str, pipe } from "effect";
import semver from "semver";

/** @hime5 msch.specifier-ranges.own-scope-sign */
const OWN_SCOPE_SIGN = "~";

/** @hime5 msch.specifier-ranges.other-scope-sign */
const OTHER_SCOPE_SIGN = "^";

/**
 * @hime5 msch.specifier-ranges.constraint
 * @internal
 */
export interface StandaloneConstraint {
  readonly requirer: string;
  readonly listed: string;
  readonly target: string;
  readonly range: string;
}

const normalizeWorkspace = (
  rest: string,
  installedVersion: Option.Option<string>,
): Option.Option<string> => {
  if (rest === "^" || rest === "~") {
    return pipe(
      installedVersion,
      Option.map((version) => `${rest}${version}`),
    );
  }
  if (rest === "*") {
    return pipe(
      installedVersion,
      Option.map((version) => `${OWN_SCOPE_SIGN}${version}`),
    );
  }
  return Option.some(rest);
};

/** @internal */
export const normalizeSpecifier = (
  specifier: string,
  installedVersion: Option.Option<string>,
  ownScope: boolean,
): Option.Option<string> => {
  if (Str.startsWith(SPECIFIER_PROTOCOL.workspace)(specifier)) {
    return normalizeWorkspace(
      Str.slice(SPECIFIER_PROTOCOL.workspace.length)(specifier),
      installedVersion,
    );
  }
  if (!Str.startsWith(SPECIFIER_PROTOCOL.catalog)(specifier)) {
    return Option.some(specifier);
  }
  const sign = Bool.match(ownScope, {
    onTrue: () => OWN_SCOPE_SIGN,
    onFalse: () => OTHER_SCOPE_SIGN,
  });
  return pipe(
    installedVersion,
    Option.map((version) => `${sign}${version}`),
  );
};

/** @internal */
export const isConflictingPair = (
  left: StandaloneConstraint,
  right: StandaloneConstraint,
): boolean => {
  if (left.requirer === right.requirer && left.range === right.range) {
    return false;
  }
  if (semver.validRange(left.range) === null || semver.validRange(right.range) === null) {
    return false;
  }
  return !semver.intersects(left.range, right.range);
};
