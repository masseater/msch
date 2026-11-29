import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";

import { fieldsOf } from "#/entities/package/index.ts";
import type { Fields } from "#/entities/package/index.ts";
import { workspaceManifest } from "#/entities/workspace/index.ts";
import type { Problem, RuleName } from "#/shared/lib/problem.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";

import { uncatalogedDependencies } from "./uncataloged-dependencies.ts";

const WORKSPACE_FILE = "pnpm-workspace.yaml";
const FIRST_LINE = 1;
const FIRST_COLUMN = 1;
const RULE: RuleName = "prune-setting-off";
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

const decodeTrue = Schema.decodeUnknownOption(Schema.Literal(true));

const lineOf =
  (source: string) =>
  (setting: string): number =>
    pipe(
      Str.split(source, "\n"),
      Arr.findFirstIndex(Str.startsWith(`${setting}:`)),
      Option.match({ onNone: () => FIRST_LINE, onSome: (index) => index + FIRST_LINE }),
    );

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

/** @internal */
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
