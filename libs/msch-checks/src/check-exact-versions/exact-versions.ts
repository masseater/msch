import { DEPENDENCY_SECTION } from "@r_masseater/glossary";
import { SPECIFIER_PROTOCOL } from "@r_masseater/msch-vocabulary";
import type { specifiedIn } from "@r_masseater/msch-workspace/package";
import { scanDependencySpecifiers } from "@r_masseater/msch-workspace/package";
import { isOwnPackage, packageRoutes } from "@r_masseater/msch-workspace/package-routes";
import type { problemAtPosition } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import semver from "semver";

type Specified = ReturnType<typeof specifiedIn>[number];

type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.exact-versions.rule */
const RULE: RuleName = "version-range";

/** @hime5 msch.exact-versions.npm-prefix */
const NPM_PREFIX = "npm:";

/** @hime5 msch.exact-versions.path-like */
const PATH_LIKE = "/";

/** @hime5 msch.exact-versions.start */
const START = 0;

/** @hime5 msch.exact-versions.step */
const STEP = 1;

/** @hime5 msch.exact-versions.current-workspace */
const CURRENT_WORKSPACE = "*";

/** @hime5 msch.exact-versions.message */
const MESSAGE =
  "is a range. The lockfile decides the version anyway, so a range only lets the next install move it without a diff. Write the exact version the lockfile resolves; `msch publish` widens `dependencies` and `peerDependencies` to `^` in the published package, and to `~` for packages of its own scope.";

/** @hime5 msch.exact-versions.workspace-message */
const WORKSPACE_MESSAGE =
  "is a range, and the published package keeps it as one. Write `workspace:*`, which publishes as `~` and the version of that workspace, so the package starts from the version it was built and tested with and takes its later patches.";

/** @hime5 msch.exact-versions.own-peer-message */
const OWN_PEER_MESSAGE =
  "is a range on a package of this repository's own scope. Write the exact version, or `workspace:*` for a workspace of this repository; `msch publish` turns either into a `~` range from that version in the published package.";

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
  const version = Str.slice(separator.value + STEP)(rest);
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

const isWorkspaceRange = (specifier: string): boolean => {
  if (!Str.startsWith(SPECIFIER_PROTOCOL.workspace)(specifier)) {
    return false;
  }
  const version = Str.slice(SPECIFIER_PROTOCOL.workspace.length)(specifier);
  return version !== CURRENT_WORKSPACE && semver.valid(version) === null;
};

const ranged = (specifier: string): boolean => isRange(specifier) || isWorkspaceRange(specifier);

const messageOf =
  (fallback: string) =>
  (range: Specified): string => {
    if (isWorkspaceRange(range.specifier)) {
      return `\`${range.name}\` \`${range.specifier}\` ${WORKSPACE_MESSAGE}`;
    }
    return `\`${range.name}\` \`${range.specifier}\` ${fallback}`;
  };

/** @internal */
export const checkExactVersions = Effect.fn(function* checkExactVersions(root: string) {
  const routes = yield* packageRoutes(root);
  const installed = yield* scanDependencySpecifiers(root, {
    rule: RULE,
    matches: ranged,
    message: messageOf(MESSAGE),
  });
  const peers = yield* scanDependencySpecifiers(root, {
    rule: RULE,
    matches: (specifier, name) => isOwnPackage(routes)(name) && ranged(specifier),
    message: messageOf(OWN_PEER_MESSAGE),
    sections: [DEPENDENCY_SECTION.peerDependencies],
    includeCatalogs: false,
  });
  return [...installed, ...peers];
});
