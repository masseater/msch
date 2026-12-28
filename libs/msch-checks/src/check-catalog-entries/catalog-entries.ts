import { PNPM_WORKSPACE_FILE } from "@r_masseater/glossary";
import { fieldsOf } from "@r_masseater/msch-workspace/package";
import { workspaceManifest } from "@r_masseater/msch-workspace/workspace";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";

import { pinnedConfigDependencies } from "./pinned-config-dependencies.ts";
import { releaseAgeGaps } from "./release-age-gaps.ts";
import { uncatalogedDependencies } from "./uncataloged-dependencies.ts";

type Fields = ReturnType<typeof fieldsOf>;

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.catalog-entries.first-line */
const FIRST_LINE = 1;

/** @hime5 msch.catalog-entries.first-column */
const FIRST_COLUMN = 1;

/** @hime5 msch.catalog-entries.rule */
const RULE: RuleName = "prune-setting-off";

/** @hime5 msch.catalog-entries.age-rule */
const AGE_RULE: RuleName = "release-age-gap";

/** @hime5 msch.catalog-entries.age-exclude */
const AGE_EXCLUDE = "minimumReleaseAgeExclude";

/** @hime5 msch.catalog-entries.prune-settings */
const PRUNE_SETTINGS: readonly [string, string][] = [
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

const pruneProblems = Effect.fn(function* pruneProblems(file: string, settings: Fields) {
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

const ageProblems = Effect.fn(function* ageProblems(
  root: string,
  settings: Fields,
  presetSettings: Readonly<Record<string, unknown>>,
) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, PNPM_WORKSPACE_FILE);
  const [read, gaps] = yield* Effect.all(
    [files.readFile(file), releaseAgeGaps(root, settings, presetSettings)],
    { concurrency: "unbounded" },
  );
  return pipe(
    Option.liftPredicate(gaps, Arr.isReadonlyArrayNonEmpty),
    Option.map((names): Problem => ({
      file,
      line: lineOf(Option.getOrElse(read, () => ""))(AGE_EXCLUDE),
      column: FIRST_COLUMN,
      rule: AGE_RULE,
      message: `Add ${pipe(
        names,
        Arr.map((name) => `\`${name}\``),
        Arr.join(", "),
      )} to \`${AGE_EXCLUDE}\`. msch's Renovate preset raises them as soon as they are published, and pnpm refuses a version until \`minimumReleaseAge\` has passed, so the install in CI fails.`,
    })),
    Option.toArray,
  );
});

const pinnedProblems = Effect.fn(function* pinnedProblems(file: string, settings: Fields) {
  const files = yield* RepositoryFiles;
  const read = yield* files.readFile(file);
  return pipe(
    read,
    Option.match({
      onNone: (): readonly Problem[] => [],
      onSome: (source) => pinnedConfigDependencies(file, source, settings),
    }),
  );
});

/** @internal */
export const checkCatalogEntries = Effect.fn(function* checkCatalogEntries(
  root: string,
  presetSettings: Readonly<Record<string, unknown>>,
) {
  const files = yield* RepositoryFiles;
  const manifest = yield* workspaceManifest(root);
  const pruned = yield* Option.match(manifest, {
    onNone: () => Effect.succeed<readonly Problem[]>([]),
    onSome: (settings) => pruneProblems(files.join(root, PNPM_WORKSPACE_FILE), fieldsOf(settings)),
  });
  const aged = yield* Option.match(manifest, {
    onNone: () => Effect.succeed<readonly Problem[]>([]),
    onSome: (settings) => ageProblems(root, fieldsOf(settings), presetSettings),
  });
  const pinned = yield* Option.match(manifest, {
    onNone: () => Effect.succeed<readonly Problem[]>([]),
    onSome: (settings) => pinnedProblems(files.join(root, PNPM_WORKSPACE_FILE), fieldsOf(settings)),
  });
  const uncataloged = yield* Option.match(manifest, {
    onNone: () => Effect.succeed<readonly Problem[]>([]),
    onSome: () => uncatalogedDependencies(root),
  });
  return [...pruned, ...aged, ...pinned, ...uncataloged];
});
