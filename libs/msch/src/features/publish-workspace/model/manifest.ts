import { unscopedNameOf } from "@r_masseater/node-repo/kestrion";
import type { VersionedPackageJson } from "@r_masseater/node-repo/kestrion";
import { Option, pipe } from "effect";

/**
 * Placeholder version a workspace keeps until it is released for the first time, so it is never
 * published or tagged.
 * @hime5 msch.manifest.unversioned
 */
const UNVERSIONED = "0.0.0";

/**
 * Directory of the repository's own root workspace, whose release tags carry no package name.
 * @hime5 msch.manifest.root-directory
 */
const ROOT = ".";

/**
 * Package name without its npm scope, used as the stem of release tags and environments.
 * @internal
 */
export const releaseName = ({ name }: Pick<VersionedPackageJson, "name">): string =>
  unscopedNameOf(name);

/**
 * Tells whether a workspace sits at the repository root rather than in a subdirectory.
 * @internal
 */
export const isRoot = (directory: string): boolean => directory === ROOT;

/**
 * Workspace location, package name and version from which a git release tag is derived.
 * @internal
 */
export interface Tagged extends Pick<VersionedPackageJson, "name" | "version"> {
  readonly directory: string;
}

/**
 * Builds the git tag of a release, a bare v-prefixed version at the root and prefixed with the
 * unscoped package name elsewhere.
 * @internal
 */
export const tagOf = ({ directory, name, version }: Tagged): string => {
  if (isRoot(directory)) {
    return `v${version}`;
  }
  return `${releaseName({ name })}-v${version}`;
};

/**
 * Names the GitHub deployment environment that guards the release job of a package.
 * @internal
 */
export const environmentOf = (manifest: Pick<VersionedPackageJson, "name">): string =>
  `${releaseName(manifest)}-release`;

/**
 * Tells whether a workspace has left the placeholder version and so is ready to be released.
 * @internal
 */
export const isVersioned = ({ version }: Pick<VersionedPackageJson, "version">): boolean =>
  version !== UNVERSIONED;

/**
 * Tells whether a package is published to npm, which every package not marked private is.
 * @internal
 */
export const goesToNpm = (manifest: Pick<VersionedPackageJson, "private">): boolean =>
  !pipe(
    Option.fromUndefinedOr(manifest.private),
    Option.getOrElse(() => false),
  );
