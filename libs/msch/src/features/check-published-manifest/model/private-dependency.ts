import { RUNTIME_SECTIONS } from "@r_masseater/node-repo/kestrion";
import type { PackageJson } from "@r_masseater/node-repo/kestrion";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Option, Record as Rec, String as Str, pipe } from "effect";

import { problemAtIndex } from "#/shared/lib/text-position.ts";
import type { PublishedFile } from "#/shared/package/index.ts";

/**
 * Rule that flags a published package which needs a private workspace package at run time.
 * @hime5 msch.private-dependency.rule
 */
const RULE: RuleName = "private-workspace-dependency";

/**
 * Offset used when a package name cannot be found in the manifest text.
 * @hime5 msch.private-dependency.start
 */
const START = 0;

/** A manifest section whose packages are installed with the published package. */
type Section = (typeof RUNTIME_SECTIONS)[number];

/** A package that a published manifest needs at run time, with the section that lists it. */
interface Listed {
  readonly section: Section;
  readonly name: string;
}

/** Lists every package that a manifest needs at run time. */
const listedIn = (manifest: PackageJson): readonly Listed[] =>
  pipe(
    RUNTIME_SECTIONS,
    Arr.flatMap((section) =>
      pipe(
        Option.fromUndefinedOr(manifest[section]),
        Option.map(Rec.keys),
        Option.getOrElse((): readonly string[] => []),
        Arr.map((name): Listed => ({ section, name })),
      ),
    ),
  );

/**
 * Explains why a private package cannot be a runtime dependency and that it belongs in
 * devDependencies to be bundled.
 */
const messageFor = ({ section, name }: Listed): string =>
  `lists the private workspace package "${name}" in ${section}. A private package is never on npm, so pnpm refuses to pack this package and an install could not resolve it. Move "${name}" to devDependencies so that vp pack bundles it.`;

/**
 * Finds where a package name is written in a manifest, so the finding can point at it.
 * @internal
 */
export const quotedNameIndex =
  (source: string) =>
  (name: string): number =>
    pipe(
      Str.indexOf(`"${name}"`)(source),
      Option.getOrElse(() => START),
    );

/**
 * Reports each private workspace package that a published manifest needs at run time.
 * @internal
 */
export const privateDependencyProblems =
  (privateNames: ReadonlySet<string>) =>
  (found: PublishedFile): readonly Problem[] =>
    pipe(
      listedIn(found.manifest),
      Arr.filter(({ name }) => privateNames.has(name)),
      Arr.map((listed) =>
        problemAtIndex(RULE)(found.entry.file, found.source)(
          quotedNameIndex(found.source)(listed.name),
          messageFor(listed),
        ),
      ),
    );
