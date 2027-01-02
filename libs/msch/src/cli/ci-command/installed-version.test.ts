import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Option, String as Str } from "effect";
import { constant, constantFrom, integer, oneof, record } from "fast-check";

import { staleProblem } from "./installed-version.ts";

/** @hime5 msch.test.installed-version.runs */
const RUNS = 100;

/** @hime5 msch.test.installed-version.lowest */
const LOWEST = 0;

/** @hime5 msch.test.installed-version.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.installed-version.max-part */
const MAX_PART = 25;

/** @hime5 msch.test.installed-version.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.installed-version.authority */
const AUTHORITY = "libs/msch/src/check-workflows/installed-version.ts and repository#2281";

/** @hime5 msch.test.installed-version.range-prefixes */
const RANGE_PREFIXES: readonly string[] = ["", "^", "~"];

/** @hime5 msch.test.installed-version.field-check */
interface FieldCheck {
  readonly observations: readonly Observation[];
  readonly checkpoint: string;
  readonly law: string;
  readonly expected: unknown;
}

/** @hime5 msch.test.installed-version.version-arb */
const versionArb = record({
  major: integer({ min: LOWEST, max: MAX_PART }),
  minor: integer({ min: LOWEST, max: MAX_PART }),
  patch: integer({ min: LOWEST, max: MAX_PART }),
}).map(({ major, minor, patch }) => `${String(major)}.${String(minor)}.${String(patch)}`);

/** @hime5 msch.test.installed-version.declared-arb */
const declaredArb = oneof(
  record({ kind: constant("none") }),
  record({
    kind: constant("some"),
    prefix: constantFrom(...RANGE_PREFIXES),
    version: versionArb,
  }),
);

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

oracleProperty({
  id: "msch.check-workflows.stale-problem",
  owns: ["src/cli/ci-command/installed-version.ts#staleProblem"],
  law: {
    statement:
      "staleProblem returns Option.none when no version is declared or the declared version (ignoring a single leading ^ or ~) equals the installed version; otherwise it returns Option.some mentioning the installed version, the declared exact version, and Run `vp install`.",
    authority: AUTHORITY,
    limits: "Evaluated on finite major.minor.patch versions with optional ^ or ~ range prefixes.",
  },
  histories: {
    arbitrary: record({
      installed: versionArb,
      declared: declaredArb,
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => {
    if (plan.declared.kind === "none" || plan.declared.version === plan.installed) {
      return {
        hasProblem: false,
        mentionsInstalled: false,
        mentionsDeclared: false,
        mentionsVpInstall: false,
      };
    }
    return {
      hasProblem: true,
      mentionsInstalled: true,
      mentionsDeclared: true,
      mentionsVpInstall: true,
    };
  },
  driver: (plan, observe) => {
    let declared = Option.none<string>();
    if (plan.declared.kind === "some") {
      declared = Option.some(`${plan.declared.prefix}${plan.declared.version}`);
    }
    const problem = staleProblem({ installed: plan.installed, declared });
    const message = Option.getOrElse(problem, () => "");
    observe("hasProblem", Option.isSome(problem));
    observe("mentionsInstalled", Option.isSome(problem) && Str.includes(plan.installed)(message));
    observe(
      "mentionsDeclared",
      Option.isSome(problem) &&
        plan.declared.kind === "some" &&
        Str.includes(plan.declared.version)(message),
    );
    observe(
      "mentionsVpInstall",
      Option.isSome(problem) && Str.includes("Run `vp install`")(message),
    );
  },
  check: (_plan, observations, expected) =>
    combineVerdicts([
      checkField({
        observations,
        checkpoint: "hasProblem",
        law: "staleProblem presence",
        expected: expected.hasProblem,
      }),
      checkField({
        observations,
        checkpoint: "mentionsInstalled",
        law: "staleProblem names installed version",
        expected: expected.mentionsInstalled,
      }),
      checkField({
        observations,
        checkpoint: "mentionsDeclared",
        law: "staleProblem names declared version",
        expected: expected.mentionsDeclared,
      }),
      checkField({
        observations,
        checkpoint: "mentionsVpInstall",
        law: "staleProblem instructs running vp install",
        expected: expected.mentionsVpInstall,
      }),
    ]),
});
