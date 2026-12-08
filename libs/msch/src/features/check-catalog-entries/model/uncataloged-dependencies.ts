import { PACKAGE_JSON_FILE } from "@r_masseater/node-repo/kestrion";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, String as Str, pipe } from "effect";

import { scanText } from "#/shared/lib/scanned-files.ts";
import type { Listed } from "#/shared/lib/scanned-files.ts";
import { positionOf } from "#/shared/lib/text-position.ts";
import { manifestSpecifiers, manifestPattern, offsetIn } from "#/shared/package/index.ts";
import type { Specified } from "#/shared/package/index.ts";
import { workspaceProjects } from "#/shared/workspace/index.ts";

/**
 * Rule name under which a version written outside the catalog is reported.
 * @hime5 msch.uncataloged-dependencies.rule
 */
const RULE: RuleName = "uncataloged-dependency";

/**
 * Specifier prefixes whose version something other than the manifest owns.
 * @hime5 msch.uncataloged-dependencies.owned-elsewhere
 */
const OWNED_ELSEWHERE: readonly string[] = ["catalog:", "workspace:", "link:", "file:"];

/**
 * Directory of the root workspace relative to the repository.
 * @hime5 msch.uncataloged-dependencies.root-directory
 */
const ROOT_DIRECTORY = ".";

/**
 * Manifest that marks a directory as a Claude Code plugin.
 * @hime5 msch.uncataloged-dependencies.plugin-manifest
 */
const PLUGIN_MANIFEST = ".claude-plugin/plugin.json";

/**
 * Explains why a version belongs in the catalog instead of the manifest.
 * @hime5 msch.uncataloged-dependencies.message
 */
const MESSAGE =
  "is a version written in this package.json. Add it to the catalog in pnpm-workspace.yaml and write `catalog:` here, so that one entry owns the version and every package that uses the dependency moves together.";

/** Tells whether a specifier takes its version from the catalog, a workspace or a path. */
const isOwnedElsewhere = ({ specifier }: Specified): boolean =>
  pipe(
    OWNED_ELSEWHERE,
    Arr.some((protocol) => Str.startsWith(protocol)(specifier)),
  );

/** Reports each dependency of a manifest that writes its own version. */
const problemsIn = (entry: Listed, source: string): readonly Problem[] =>
  pipe(
    manifestSpecifiers(source),
    Arr.filter((found) => !isOwnedElsewhere(found)),
    Arr.map((found): Problem => ({
      file: entry.file,
      ...positionOf(source)(offsetIn(source)(manifestPattern(found))),
      rule: RULE,
      message: `\`${found.name}\` \`${found.specifier}\` ${MESSAGE}`,
    })),
  );

/**
 * Reports dependency versions written in installed manifests instead of the pnpm catalog.
 * @internal
 */
export const uncatalogedDependencies = Effect.fn("uncatalogedDependencies")(
  function* uncatalogedDependencies(root: string) {
    const files = yield* RepositoryFiles;
    const projects = yield* workspaceProjects(root);
    const installed = yield* pipe(
      projects,
      Effect.filter(({ directory, published }) =>
        files
          .exists(files.join(root, directory, PLUGIN_MANIFEST))
          .pipe(Effect.map((found) => published || !found)),
      ),
      Effect.map(Arr.map(({ directory }) => directory)),
    );
    const listed = pipe(
      [ROOT_DIRECTORY, ...installed],
      Arr.map((directory): Listed => {
        const name = files.join(directory, PACKAGE_JSON_FILE);
        return { name, file: files.join(root, name) };
      }),
    );
    return yield* scanText(listed, problemsIn);
  },
);
