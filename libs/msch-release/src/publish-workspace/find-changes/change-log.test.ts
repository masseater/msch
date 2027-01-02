import { DEPENDENCY_SECTION } from "@r_masseater/glossary";
import type { namesIn, optionalPeerNames } from "@r_masseater/pnpm-files";
import type { readWorkspaceManifest } from "@r_masseater/pnpm-files/pnpm";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Option, pipe } from "effect";
import type { Effect } from "effect";
import { boolean, constantFrom, record } from "fast-check";

import { catalogedOf, movedIn } from "./change-log.ts";

type WorkspaceManifest = Option.Option.Value<
  Effect.Success<ReturnType<typeof readWorkspaceManifest>>
>;

type PackageJson = Parameters<typeof optionalPeerNames>[0];
type DependencySection = Parameters<typeof namesIn>[1][number];

/** @hime5 msch.test.change-log.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.change-log.runs */
const RUNS = 100;

/** @hime5 msch.test.change-log.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.change-log.authority */
const AUTHORITY = "libs/msch/AGENTS.md";

/** @hime5 msch.test.change-log.catalog */
type Catalog = "default" | "stack";

/** @hime5 msch.test.change-log.plan */
interface Plan {
  readonly runtime: boolean;
  readonly catalog: Catalog;
  readonly referenced: boolean;
  readonly movedCatalog: Catalog;
  readonly moved: boolean;
  readonly otherMoved: boolean;
}

/** @hime5 msch.test.change-log.plan-arb */
const planArb = record({
  runtime: boolean(),
  catalog: constantFrom<Catalog>("default", "stack"),
  referenced: boolean(),
  movedCatalog: constantFrom<Catalog>("default", "stack"),
  moved: boolean(),
  otherMoved: boolean(),
});

/** @hime5 msch.test.change-log.specifiers */
const SPECIFIERS: Readonly<Record<Catalog, string>> = {
  default: "catalog:",
  stack: "catalog:stack",
};

/** @hime5 msch.test.change-log.kept-version */
const KEPT_VERSION = "1.0.0";

/** @hime5 msch.test.change-log.raised-version */
const RAISED_VERSION = "1.0.1";

/** @hime5 msch.test.change-log.still */
const STILL = { "@r_masseater/dep": "9.9.9" };

const versionOf = (moved: boolean): string => {
  if (moved) {
    return RAISED_VERSION;
  }
  return KEPT_VERSION;
};

const sectionOf = (plan: Plan): DependencySection => {
  if (plan.runtime) {
    return DEPENDENCY_SECTION.peerDependencies;
  }
  return DEPENDENCY_SECTION.devDependencies;
};

const referencesOf = (plan: Plan): Readonly<Record<string, string>> => {
  if (plan.referenced) {
    return { "@r_masseater/dep": SPECIFIERS[plan.catalog] };
  }
  return {};
};

const manifestOf = (plan: Plan): PackageJson => {
  const references = referencesOf(plan);
  return {
    name: "@r_masseater/tool",
    version: "1.0.0",
    [sectionOf(plan)]: { other: "^1.0.0", ...references },
  };
};

const workspaceOf = (plan: Plan, dep: string, other: string): Option.Option<WorkspaceManifest> => {
  const catalogs: Readonly<Record<Catalog, Readonly<Record<string, string>>>> = {
    default: STILL,
    stack: STILL,
    [plan.movedCatalog]: { "@r_masseater/dep": dep, other },
  };
  const manifest: WorkspaceManifest = {
    packages: ["libs/*"],
    catalog: { ...catalogs.default },
    catalogs: { stack: { ...catalogs.stack } },
  };
  return Option.some(manifest);
};

const movedFor = (plan: Plan): boolean => {
  const commit = {
    message: "fix(deps): raise",
    before: workspaceOf(plan, versionOf(false), versionOf(false)),
    after: workspaceOf(plan, versionOf(plan.moved), versionOf(plan.otherMoved)),
  };
  return movedIn(catalogedOf(manifestOf(plan)), commit);
};

const verdictOf = (law: string, actual: unknown, expected: unknown): Verdict =>
  differs(law, law, actual, expected) ?? pass;

const observedOf = (observations: readonly Observation[]): unknown =>
  pipe(
    Arr.head(observations),
    Option.map(({ value }) => value),
    Option.getOrUndefined,
  );

oracleProperty({
  id: "msch.publish-workspace.change-log",
  owns: [
    "src/publish-workspace/find-changes/change-log.ts#catalogedOf",
    "src/publish-workspace/find-changes/change-log.ts#movedIn",
  ],
  law: {
    statement:
      "A commit to pnpm-workspace.yaml counts for a package only when it changes the catalog entry that one of the package's runtime dependencies takes with catalog:, in the catalog the specifier names.",
    authority: AUTHORITY,
    limits:
      "Evaluated on one cataloged own-scope dependency in the default or a named catalog, in a runtime or dev section, with or without a change to it or to an unreferenced entry.",
  },
  histories: {
    arbitrary: planArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) =>
    plan.referenced && plan.runtime && plan.moved && plan.movedCatalog === plan.catalog,
  driver: (plan, observe) => {
    observe("moved", movedFor(plan));
  },
  check: (_plan, observations, expected) =>
    verdictOf("catalog move", observedOf(observations), expected),
});
