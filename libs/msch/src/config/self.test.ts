import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Option, Order, Record as Rec, Schema, String as Str, pipe } from "effect";

import manifest from "#package.json" with { type: "json" };

import { RENOVATE_PRESET_SETTINGS } from "./self.ts";

/** @hime5 msch.test.self.authority */
const AUTHORITY = "libs/msch/src/config/self.ts and repository#2281";

/** @hime5 msch.test.self.platform-packages */
const PLATFORM_PACKAGES = "@r_masseater/*-{darwin-arm64,linux-x64-gnu,win32-x64-msvc}";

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
  owns: ["src/config/self.ts#RENOVATE_PRESET_SETTINGS"],
  law: {
    statement:
      "The msch group of RENOVATE_PRESET_SETTINGS lists msch itself and every @r_masseater/ package in its dependencies and peerDependencies, and the pattern of their platform packages, with no missing or extra entries.",
    authority: AUTHORITY,
    limits: "Evaluated against this package's own package.json and embedded Renovate preset.",
  },
  histories: {
    enumerated: [{ group: "msch", scope: "@r_masseater/" }],
  },
  model: (): {
    readonly missingFromGroup: readonly string[];
    readonly extraInGroup: readonly string[];
  } => ({
    missingFromGroup: [],
    extraInGroup: [],
  }),
  driver: (plan, observe) => {
    const groupNames = pipe(
      Schema.decodeUnknownOption(Preset)(RENOVATE_PRESET_SETTINGS),
      Option.flatMap(({ packageRules }) =>
        Arr.findFirst(packageRules, (rule) => rule.groupName === plan.group),
      ),
      Option.flatMap((rule) => Option.fromUndefinedOr(rule.matchPackageNames)),
      Option.getOrElse((): readonly string[] => []),
    );
    const scopedNames = (dependencies: Readonly<Record<string, string>>): readonly string[] =>
      pipe(Rec.keys(dependencies), Arr.filter(Str.startsWith(plan.scope)));
    const expectedNames = Arr.dedupe([
      manifest.name,
      PLATFORM_PACKAGES,
      ...scopedNames(manifest.dependencies),
      ...scopedNames(manifest.peerDependencies),
    ]);
    observe("missingFromGroup", differenceSorted(expectedNames, new Set(groupNames)));
    observe("extraInGroup", differenceSorted(groupNames, new Set(expectedNames)));
  },
  check: (_plan, observations, expected) =>
    combineVerdicts([
      checkField({
        observations,
        checkpoint: "missingFromGroup",
        law: "renovate msch group includes all scoped dependencies",
        expected: expected.missingFromGroup,
      }),
      checkField({
        observations,
        checkpoint: "extraInGroup",
        law: "renovate msch group has no unexpected packages",
        expected: expected.extraInGroup,
      }),
    ]),
});
