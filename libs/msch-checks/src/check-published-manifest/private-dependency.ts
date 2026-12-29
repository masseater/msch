import { RUNTIME_SECTIONS } from "@r_masseater/glossary";
import type { scanPublishedManifests } from "@r_masseater/msch-workspace/package";
import { problemAtIndex } from "@r_masseater/msch-workspace/text-position";
import type { optionalPeerNames } from "@r_masseater/pnpm-files";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Option, Record as Rec, String as Str, pipe } from "effect";

type PublishedFile = Parameters<Parameters<typeof scanPublishedManifests>[1]>[0];

type PackageJson = Parameters<typeof optionalPeerNames>[0];
type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.private-dependency.rule */
const RULE: RuleName = "private-workspace-dependency";

/** @hime5 msch.private-dependency.start */
const START = 0;

type Section = (typeof RUNTIME_SECTIONS)[number];

/** @hime5 msch.private-dependency.listed */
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
