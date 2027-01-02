import { RUNTIME_SECTIONS } from "@r_masseater/glossary";
import { decodePackageJson } from "@r_masseater/pnpm-files/npm";
import { Array as Arr, Option, Record as Rec, pipe } from "effect";
import semver from "semver";

import { withPath } from "#/publish-workspace/json-field.ts";

/** @hime5 msch.installed-pins.stale-pin */
interface StalePin {
  readonly path: readonly string[];
  readonly version: string;
}

const isUnmet = (specifier: string, version: string): boolean =>
  semver.validRange(specifier) !== null && !semver.satisfies(version, specifier);

const stalePins = (
  text: string,
  installed: Readonly<Record<string, string>>,
): readonly StalePin[] =>
  pipe(
    Option.toArray(decodePackageJson(text)),
    Arr.flatMap((manifest) =>
      pipe(
        RUNTIME_SECTIONS,
        Arr.flatMap((section) =>
          pipe(
            Rec.toEntries(manifest[section] ?? {}),
            Arr.flatMap(([name, specifier]) =>
              pipe(
                Rec.get(installed, name),
                Option.filter((version) => isUnmet(specifier, version)),
                Option.map((version): StalePin => ({ path: [section, name], version })),
                Option.toArray,
              ),
            ),
          ),
        ),
      ),
    ),
  );

/** @internal */
export const withInstalledPins = (
  text: string,
  installed: Readonly<Record<string, string>>,
): string => {
  let written = text;
  for (const { path, version } of stalePins(text, installed)) {
    written = withPath(written, path, version);
  }
  return written;
};
