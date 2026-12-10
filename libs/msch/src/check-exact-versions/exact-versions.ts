import type { RuleName } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import semver from "semver";

import { scanDependencySpecifiers } from "#/package/index.ts";

/** @hime5 msch.exact-versions.rule */
const RULE: RuleName = "version-range";

/** @hime5 msch.exact-versions.npm-prefix */
const NPM_PREFIX = "npm:";

/** @hime5 msch.exact-versions.path-like */
const PATH_LIKE = "/";

/** @hime5 msch.exact-versions.start */
const START = 0;

/** @hime5 msch.exact-versions.one */
const ONE = 1;

/** @hime5 msch.exact-versions.message */
const MESSAGE =
  "is a range. The lockfile decides the version anyway, so a range only lets the next install move it without a diff. Write the exact version the lockfile resolves; `msch publish` widens `dependencies` and `peerDependencies` to `^` in the published package.";

/** @hime5 msch.exact-versions.scheme-characters */
const SCHEME_CHARACTERS = new Set(Str.split("")("abcdefghijklmnopqrstuvwxyz+"));

const versionOf = (specifier: string): string => {
  if (!Str.startsWith(NPM_PREFIX)(specifier)) {
    return specifier;
  }
  const rest = Str.slice(NPM_PREFIX.length)(specifier);
  const separator = Str.lastIndexOf("@")(rest);
  if (Option.isNone(separator) || separator.value === START) {
    return specifier;
  }
  const version = Str.slice(separator.value + ONE)(rest);
  if (Str.isNonEmpty(version)) {
    return version;
  }
  return specifier;
};

const hasProtocol = (specifier: string): boolean => {
  if (URL.canParse(specifier)) {
    return true;
  }
  const colon = Str.indexOf(":")(specifier);
  if (Option.isNone(colon) || colon.value === START) {
    return false;
  }
  const scheme = Str.slice(START, colon.value)(specifier);
  return pipe(
    Str.split("")(scheme),
    Arr.every((character) => SCHEME_CHARACTERS.has(character)),
  );
};

/** @internal */
export const isRange = (specifier: string): boolean => {
  const version = versionOf(specifier);
  return (
    !hasProtocol(version) && !Str.includes(PATH_LIKE)(version) && semver.valid(version) === null
  );
};

/** @internal */
export const checkExactVersions = Effect.fn("checkExactVersions")(function* checkExactVersions(
  root: string,
) {
  return yield* scanDependencySpecifiers(root, {
    rule: RULE,
    matches: isRange,
    message: (range) => `\`${range.name}\` \`${range.specifier}\` ${MESSAGE}`,
  });
});
