import { scopeOfName } from "@r_masseater/msch-workspace/registries";
import { selects } from "@r_masseater/quinvaro/glob";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Option, Order, Record as Rec, Schema, String as Str, pipe } from "effect";

import manifest from "#package.json" with { type: "json" };

import { RENOVATE_PRESET_SETTINGS } from "./config-self.ts";

/** @hime5 msch.test.self.authority */
const AUTHORITY = "libs/msch/src/cli/work-tree-checks/config-self/index.ts and repository#2281";

/** @hime5 msch.test.self.platform-targets */
const PLATFORM_TARGETS: readonly string[] = ["darwin-arm64", "linux-x64-gnu", "win32-x64-msvc"];

/** @hime5 msch.test.self.outside-scope-samples */
const OUTSIDE_SCOPE_SAMPLES: readonly string[] = [
  "effect",
  "@effect/platform-node",
  "@tanstack/oracles",
];

/** @hime5 msch.test.self.names */
const Names = Schema.String.pipe(Schema.Array, Schema.optionalKey);

/** @hime5 msch.test.self.rule */
const Rule = Schema.Struct({
  groupName: Schema.optionalKey(Schema.String),
  matchPackageNames: Names,
});

/** @hime5 msch.test.self.preset */
const Preset = Schema.Struct({ packageRules: Schema.Array(Rule) });

/** @hime5 msch.test.self.field-check */
interface FieldCheck {
  readonly observations: readonly Observation[];
  readonly checkpoint: string;
  readonly law: string;
  readonly expected: unknown;
}

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

const checkField = ({ observations, checkpoint, law, expected }: FieldCheck): Verdict =>
  differs(checkpoint, law, observedAt(observations, checkpoint), expected) ?? pass;

const combineVerdicts = (verdicts: readonly Verdict[]): Verdict => {
  for (const verdict of verdicts) {
    if (verdict.kind === "violation") {
      return verdict;
    }
  }
  return pass;
};

const differenceSorted = (
  items: readonly string[],
  excluded: ReadonlySet<string>,
): readonly string[] =>
  pipe(
    items,
    Arr.filter((name) => !excluded.has(name)),
    Arr.sortBy(Order.String),
  );

oracleProperty({
  id: "msch.config.renovate-preset-group-members",
  owns: ["src/cli/work-tree-checks/config-self/config-self.ts#RENOVATE_PRESET_SETTINGS"],
  law: {
    statement:
      "The npm msch group of RENOVATE_PRESET_SETTINGS uses the own-scope glob pattern (@r_masseater/**), matching msch itself, every own-scope package in dependencies/devDependencies/peerDependencies, and platform packages, while excluding packages outside the own scope.",
    authority: AUTHORITY,
    limits: "Evaluated against this package's own package.json and embedded Renovate preset.",
  },
  histories: {
    enumerated: [{ group: "msch" }],
  },
  model: (): {
    readonly missingPatterns: readonly string[];
    readonly extraPatterns: readonly string[];
    readonly unmatchedOwnPackages: readonly string[];
    readonly matchedOutsideScope: readonly string[];
  } => ({
    missingPatterns: [],
    extraPatterns: [],
    unmatchedOwnPackages: [],
    matchedOutsideScope: [],
  }),
  driver: (plan, observe) => {
    const groupPatterns = pipe(
      Schema.decodeOption(Preset)(RENOVATE_PRESET_SETTINGS),
      Option.flatMap(({ packageRules }) =>
        Arr.findFirst(
          packageRules,
          (rule) =>
            rule.groupName === plan.group &&
            Option.isSome(Option.fromUndefinedOr(rule.matchPackageNames)),
        ),
      ),
      Option.flatMap((rule) => Option.fromUndefinedOr(rule.matchPackageNames)),
      Option.getOrElse((): readonly string[] => []),
    );
    const scope = Option.getOrElse(scopeOfName(manifest.name), () => manifest.name);
    const scopedNames = (dependencies: Readonly<Record<string, string>>): readonly string[] =>
      pipe(Rec.keys(dependencies), Arr.filter(Str.startsWith(scope)));
    const ownPackages = Arr.dedupe([
      manifest.name,
      ...scopedNames(manifest.dependencies),
      ...scopedNames(manifest.devDependencies),
      ...scopedNames(manifest.peerDependencies),
      ...pipe(
        PLATFORM_TARGETS,
        Arr.map((target) => `${scope}y8-${target}`),
      ),
    ]);
    const matches = selects(groupPatterns);
    observe("missingPatterns", differenceSorted([`${scope}**`], new Set(groupPatterns)));
    observe("extraPatterns", differenceSorted(groupPatterns, new Set([`${scope}**`])));
    observe(
      "unmatchedOwnPackages",
      pipe(
        ownPackages,
        Arr.filter((name) => !matches(name)),
        Arr.sortBy(Order.String),
      ),
    );
    observe(
      "matchedOutsideScope",
      pipe(OUTSIDE_SCOPE_SAMPLES, Arr.filter(matches), Arr.sortBy(Order.String)),
    );
  },
  check: (_plan, observations, expected) =>
    combineVerdicts([
      checkField({
        observations,
        checkpoint: "missingPatterns",
        law: "renovate msch group uses the own-scope glob pattern",
        expected: expected.missingPatterns,
      }),
      checkField({
        observations,
        checkpoint: "extraPatterns",
        law: "renovate msch group has no extra package patterns",
        expected: expected.extraPatterns,
      }),
      checkField({
        observations,
        checkpoint: "unmatchedOwnPackages",
        law: "renovate msch group matches every own-scope package and platform package",
        expected: expected.unmatchedOwnPackages,
      }),
      checkField({
        observations,
        checkpoint: "matchedOutsideScope",
        law: "renovate msch group excludes packages outside the own scope",
        expected: expected.matchedOutsideScope,
      }),
    ]),
});
