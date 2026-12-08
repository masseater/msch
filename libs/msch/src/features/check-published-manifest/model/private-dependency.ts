import { RUNTIME_SECTIONS } from "@r_masseater/node-repo/kestrion";
import type { PackageJson } from "@r_masseater/node-repo/kestrion";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Option, Record as Rec, String as Str, pipe } from "effect";

import { problemAtIndex } from "#/shared/lib/text-position.ts";
import type { PublishedFile } from "#/shared/package/index.ts";

/** @hime5 msch.private-dependency.rule Rule that flags a published package which needs a private workspace package at run time. */
const RULE: RuleName = "private-workspace-dependency";

/** @hime5 msch.private-dependency.start Offset used when a package name cannot be found in the manifest text. */
const START = 0;

type Section = (typeof RUNTIME_SECTIONS)[number];

interface Listed {
  readonly section: Section;
  readonly name: string;
}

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

const messageFor = ({ section, name }: Listed): string =>
  `lists the private workspace package "${name}" in ${section}. A private package is never on npm, so pnpm refuses to pack this package and an install could not resolve it. Move "${name}" to devDependencies so that vp pack bundles it.`;

/** @internal */
export const quotedNameIndex =
  (source: string) =>
  (name: string): number =>
    pipe(
      Str.indexOf(`"${name}"`)(source),
      Option.getOrElse(() => START),
    );

/** @internal */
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
