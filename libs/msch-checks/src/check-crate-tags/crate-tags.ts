import { PNPM_WORKSPACE_FILE } from "@r_masseater/glossary";
import { CARGO_TOML_FILE, GIT_ATTR_EXCLUDED } from "@r_masseater/msch-vocabulary";
import { releaseTagOf } from "@r_masseater/msch-workspace/package-name";
import { problemsInFiles } from "@r_masseater/msch-workspace/scanned-files";
import { problemAtIndex } from "@r_masseater/msch-workspace/text-position";
import { workspaceManifest } from "@r_masseater/msch-workspace/workspace";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { crateTagsIn, ownCatalogEntries } from "./released-versions.ts";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];
type Specified = ReturnType<typeof ownCatalogEntries>[number];
type CrateTag = ReturnType<typeof crateTagsIn>[number];

/** @hime5 msch.crate-tags.rule */
const RULE: RuleName = "crate-tag-version";

const tagIn = ({ name, specifier }: Specified): string => releaseTagOf(name, specifier);

/** @hime5 msch.crate-tags.tag-suffix */
const TAG_SUFFIX = "-v";

/** @hime5 msch.crate-tags.prefix-start */
const START = 0;

const isReleaseOf =
  (crate: Option.Option<string>, tag: string) =>
  ({ name }: Specified): boolean => {
    const prefix = releaseTagOf(name, "");
    const crateName = Option.liftPredicate(prefix, Str.endsWith(TAG_SUFFIX)).pipe(
      Option.map((text) => Str.slice(START, text.length - TAG_SUFFIX.length)(text)),
    );
    return (
      Option.isSome(crate) && Option.contains(crateName, crate.value) && Str.startsWith(prefix)(tag)
    );
  };

const differingFrom =
  (cataloged: readonly Specified[]) =>
  ({ crate, tag }: CrateTag): Option.Option<Specified> =>
    pipe(
      cataloged,
      Arr.filter(isReleaseOf(crate, tag)),
      Option.liftPredicate((released) => !pipe(released, Arr.map(tagIn), Arr.contains(tag))),
      Option.flatMap(Arr.head),
    );

const messageOf = (tag: string, { name, specifier }: Specified): string =>
  `\`${tag}\` and \`${name}\` ${specifier} in ${PNPM_WORKSPACE_FILE} are different versions. The crate and the npm package are released together from one commit, and an add-on built with one version does not load in the other. Raise the older one to the version of the newer one, then run \`cargo update --workspace\` for a raised tag or \`vp install\` for a raised package, so that the lockfile follows.`;

const problemsIn =
  (cataloged: readonly Specified[]) =>
  (file: string, source: string): readonly Problem[] =>
    pipe(
      crateTagsIn(source),
      Arr.flatMap((found) =>
        pipe(
          differingFrom(cataloged)(found),
          Option.map((entry) =>
            problemAtIndex(RULE)(file, source)(found.index, messageOf(found.tag, entry)),
          ),
          Option.toArray,
        ),
      ),
    );

/** @internal */
export const checkCrateTags = Effect.fn(function* checkCrateTags(root: string) {
  const files = yield* RepositoryFiles;
  const [settings, manifests] = yield* Effect.all(
    [
      workspaceManifest(root),
      files.matchingFiles(root, [`:(glob)**/${CARGO_TOML_FILE}`, ...GIT_ATTR_EXCLUDED]),
    ],
    { concurrency: "unbounded" },
  );
  const cataloged = pipe(settings, Option.getOrUndefined, ownCatalogEntries);
  return yield* problemsInFiles(root, manifests, ({ file, source }) =>
    problemsIn(cataloged)(file, source),
  );
});
