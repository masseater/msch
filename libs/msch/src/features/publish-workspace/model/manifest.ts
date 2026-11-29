import { unscopedNameOf } from "@r_masseater/masseater-utils/kestrion";
import type { VersionedPackageJson } from "@r_masseater/masseater-utils/kestrion";
import { Option, pipe } from "effect";

const UNVERSIONED = "0.0.0";
const ROOT = ".";

/** @internal */
export const releaseName = ({ name }: Pick<VersionedPackageJson, "name">): string =>
  unscopedNameOf(name);

/** @internal */
export const isRoot = (directory: string): boolean => directory === ROOT;

/** @internal */
export interface Tagged extends Pick<VersionedPackageJson, "name" | "version"> {
  readonly directory: string;
}

/** @internal */
export const tagOf = ({ directory, name, version }: Tagged): string => {
  if (isRoot(directory)) {
    return `v${version}`;
  }
  return `${releaseName({ name })}-v${version}`;
};

/** @internal */
export const environmentOf = (manifest: Pick<VersionedPackageJson, "name">): string =>
  `${releaseName(manifest)}-release`;

/** @internal */
export const isVersioned = ({ version }: Pick<VersionedPackageJson, "version">): boolean =>
  version !== UNVERSIONED;

/** @internal */
export const goesToNpm = (manifest: Pick<VersionedPackageJson, "private">): boolean =>
  !pipe(
    Option.fromUndefinedOr(manifest.private),
    Option.getOrElse(() => false),
  );
