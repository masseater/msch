import { DEPENDENCY_SECTIONS, RUNTIME_SECTIONS } from "@r_masseater/glossary";
import { namesIn } from "@r_masseater/kestrion";
import type { optionalPeerNames } from "@r_masseater/kestrion";
import { decodePackageJson, decodeVersionedPackageJson } from "@r_masseater/kestrion/npm";
import type { manifestTexts } from "@r_masseater/msch-workspace/manifest-texts";
import type { problemsInFiles } from "@r_masseater/msch-workspace/scanned-files";
import type { Effect } from "effect";
import { Array as Arr, Option, Record as Rec, String as Str, pipe } from "effect";

import { isVersioned } from "./manifest.ts";

type ManifestText = Effect.Success<ReturnType<typeof manifestTexts>>[number];

type PackageJson = Parameters<typeof optionalPeerNames>[0];

/** @hime5 msch.release-changes.root */
export const ROOT = ".";

/** @hime5 msch.release-changes.files-part */
export const FILES_PART = 1;

/** @hime5 msch.release-changes.workspace-protocol */
const WORKSPACE_PROTOCOL = "workspace:";

/** @hime5 msch.release-package.package */
export type Package = Pick<Parameters<Parameters<typeof problemsInFiles>[2]>[0], "file"> & {
  readonly directory: string;
  readonly name: string;
  readonly version: string;
  readonly base: string;
  readonly previous: Option.Option<string>;
  readonly out: boolean;
  readonly text: string;
  readonly depends: readonly string[];
  readonly links: readonly string[];
  readonly installs: readonly string[];
  readonly requires: readonly string[];
};

/** @hime5 msch.release-package.hidden */
export type Hidden = Pick<Parameters<Parameters<typeof problemsInFiles>[2]>[0], "file"> & {
  readonly directory: string;
  readonly depends: readonly string[];
  readonly links: readonly string[];
};

export const partsOf = (file: string): readonly string[] =>
  pipe(file, Str.split("/"), Arr.filter(Str.isNonEmpty));

const directoryOf = (file: string): string => {
  const dirs = Arr.dropRight(partsOf(file), FILES_PART);
  if (Arr.isReadonlyArrayEmpty(dirs)) {
    return ROOT;
  }
  return Arr.join(dirs, "/");
};

const linkedIn = (
  manifest: PackageJson,
  sections: typeof DEPENDENCY_SECTIONS | typeof RUNTIME_SECTIONS,
): readonly string[] =>
  pipe(
    [...sections],
    Arr.flatMap((section) => Rec.toEntries(manifest[section] ?? {})),
    Arr.filter(([, specifier]) => Str.startsWith(WORKSPACE_PROTOCOL)(specifier)),
    Arr.map(([name]) => name),
  );

/** @internal */
export const packageAt = ({ file, text }: ManifestText): Option.Option<Package> =>
  pipe(
    decodeVersionedPackageJson(text),
    Option.filter((manifest) => manifest.private !== true && isVersioned(manifest)),
    Option.map((manifest): Package => ({
      file,
      directory: directoryOf(file),
      name: manifest.name,
      version: manifest.version,
      base: manifest.version,
      previous: Option.none(),
      out: false,
      text,
      depends: namesIn(manifest, DEPENDENCY_SECTIONS),
      links: linkedIn(manifest, DEPENDENCY_SECTIONS),
      installs: namesIn(manifest, RUNTIME_SECTIONS),
      requires: linkedIn(manifest, RUNTIME_SECTIONS),
    })),
  );

/** @internal */
export const hiddenAt = ({ file, text }: ManifestText): Option.Option<readonly [string, Hidden]> =>
  pipe(
    decodePackageJson(text),
    Option.filter((manifest) => manifest.private === true),
    Option.flatMap((manifest) =>
      Option.map(Option.fromUndefinedOr(manifest.name), (name): readonly [string, Hidden] => [
        name,
        {
          file,
          directory: directoryOf(file),
          depends: namesIn(manifest, DEPENDENCY_SECTIONS),
          links: linkedIn(manifest, DEPENDENCY_SECTIONS),
        },
      ]),
    ),
  );
