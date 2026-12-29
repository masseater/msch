import { releaseTagOf } from "@r_masseater/msch-workspace/package-name";
import { unscopedNameOf } from "@r_masseater/pnpm-files";
import type { readVersionedPackageJson } from "@r_masseater/pnpm-files/npm";
import type { Effect } from "effect";
import { Option, pipe } from "effect";

export type VersionedPackageJson = Effect.Success<ReturnType<typeof readVersionedPackageJson>>;

/** @hime5 msch.manifest.unversioned */
const UNVERSIONED = "0.0.0";

/** @hime5 msch.manifest.root-directory */
const ROOT = ".";

/** @internal */
export const releaseName = ({ name }: Pick<VersionedPackageJson, "name">): string =>
  unscopedNameOf(name);

/** @internal */
export const isRoot = (directory: string): boolean => directory === ROOT;

/**
 * @hime5 msch.manifest.tagged
 * @internal
 */
export interface Tagged extends Pick<VersionedPackageJson, "name" | "version"> {
  readonly directory: string;
}

/** @internal */
export const tagOf = ({ directory, name, version }: Tagged): string => {
  if (isRoot(directory)) {
    return `v${version}`;
  }
  return releaseTagOf(name, version);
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
