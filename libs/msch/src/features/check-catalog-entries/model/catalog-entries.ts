import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";

import { fieldsOf } from "#/shared/package/index.ts";
import type { Fields } from "#/shared/package/index.ts";
import { workspaceManifest } from "#/shared/workspace/index.ts";

import { uncatalogedDependencies } from "./uncataloged-dependencies.ts";

/**
 * pnpm settings file where the prune settings belong.
 * @hime5 msch.catalog-entries.workspace-file
 */
const WORKSPACE_FILE = "pnpm-workspace.yaml";

/**
 * Line reported when a missing setting has no line of its own.
 * @hime5 msch.catalog-entries.first-line
 */
const FIRST_LINE = 1;

/**
 * Column at which a prune setting finding is reported.
 * @hime5 msch.catalog-entries.first-column
 */
const FIRST_COLUMN = 1;

/**
 * Rule name under which a pnpm prune setting left off is reported.
 * @hime5 msch.catalog-entries.rule
 */
const RULE: RuleName = "prune-setting-off";

/**
 * pnpm settings that must be on, each with what it removes so the message can explain it.
 * @hime5 msch.catalog-entries.prune-settings
 */
const PRUNE_SETTINGS: readonly [string, string][] = [
  [
    "catalogPrune",
    "removes catalog entries no package refers to, so the catalog holds only versions in use.",
  ],
  [
    "minimumReleaseAgeExcludePrune",
    "removes `minimumReleaseAgeExclude` entries the lockfile no longer resolves, which only exempted that one version while it was new.",
  ],
];

/** Tells whether a setting value is exactly true. */
const decodeTrue = Schema.decodeUnknownOption(Schema.Literal(true));

/** Finds the line of pnpm-workspace.yaml where a setting is written. */
const lineOf =
  (source: string) =>
  (setting: string): number =>
    pipe(
      Str.split(source, "\n"),
      Arr.findFirstIndex(Str.startsWith(`${setting}:`)),
      Option.match({ onNone: () => FIRST_LINE, onSome: (index) => index + FIRST_LINE }),
    );

/** Reports each prune setting that is not turned on. */
const pruneProblems = Effect.fn("pruneProblems")(function* pruneProblems(
  file: string,
  settings: Fields,
) {
  const files = yield* RepositoryFiles;
  const read = yield* files.readFile(file);
  const at = lineOf(Option.getOrElse(read, () => ""));
  return pipe(
    PRUNE_SETTINGS,
    Arr.filter(([setting]) => Option.isNone(decodeTrue(settings[setting]))),
    Arr.map(([setting, effect]): Problem => ({
      file,
      line: at(setting),
      column: FIRST_COLUMN,
      rule: RULE,
      message: `Set \`${setting}: true\`. It ${effect}`,
    })),
  );
});

/**
 * Checks that pnpm prunes unused catalog and release-age entries and that versions go through the
 * catalog.
 * @internal
 */
export const checkCatalogEntries = Effect.fn("checkCatalogEntries")(function* checkCatalogEntries(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const manifest = yield* workspaceManifest(root);
  const pruned = yield* Option.match(manifest, {
    onNone: () => Effect.succeed<readonly Problem[]>([]),
    onSome: (settings) => pruneProblems(files.join(root, WORKSPACE_FILE), fieldsOf(settings)),
  });
  const uncataloged = yield* Option.match(manifest, {
    onNone: () => Effect.succeed<readonly Problem[]>([]),
    onSome: () => uncatalogedDependencies(root),
  });
  return [...pruned, ...uncataloged];
});
