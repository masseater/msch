import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, String as Str, pipe } from "effect";
import { array, boolean, constantFrom, record } from "fast-check";

import { modDirectoriesOf } from "./mod-directories.ts";

/** @hime5 msch.test.mod-directories.runs */
const RUNS = 100;

/** @hime5 msch.test.mod-directories.lowest */
const LOWEST = 0;

/** @hime5 msch.test.mod-directories.vacant */
const VACANT = 0;

/** @hime5 msch.test.mod-directories.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.mod-directories.max-dirs */
const MAX_DIRS = 2;

/** @hime5 msch.test.mod-directories.max-modules */
const MAX_MODULES = 5;

/** @hime5 msch.test.mod-directories.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.mod-directories.authority */
const AUTHORITY = "libs/msch/src/workspace/mod-directories.ts and repository#2281";

/** @hime5 msch.test.mod-directories.dir-names */
const DIR_NAMES: readonly string[] = ["mod", "sub", "alpha", "beta"];

/** @hime5 msch.test.mod-directories.file-names */
const FILE_NAMES: readonly string[] = ["register.tsx", "index.ts", "hook.mts"];

/** @hime5 msch.test.mod-directories.invalid-inputs */
const INVALID_INPUTS: readonly string[] = [
  '{ "hooks": {} }',
  "not json",
  "null",
  "[]",
  '{ "modules": 123 }',
  '{ "modules": [1] }',
];

/** @hime5 msch.test.mod-directories.field-check */
interface FieldCheck {
  readonly observations: readonly Observation[];
  readonly checkpoint: string;
  readonly law: string;
  readonly expected: unknown;
}

/** @hime5 msch.test.mod-directories.module-spec */
interface ModuleSpec {
  readonly dotPrefix: boolean;
  readonly dirs: readonly string[];
  readonly file: string;
}

/** @hime5 msch.test.mod-directories.module-spec-arb */
const moduleSpecArb = record({
  dotPrefix: boolean(),
  dirs: array(constantFrom(...DIR_NAMES), { minLength: LOWEST, maxLength: MAX_DIRS }),
  file: constantFrom(...FILE_NAMES),
});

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

const expectedDirOf = (dirs: readonly string[]): string => {
  if (dirs.length === VACANT) {
    return "hooks/";
  }
  return `hooks/${Arr.join(dirs, "/")}/`;
};

const modulePathOf = (spec: ModuleSpec): string => {
  let prefix = "";
  if (spec.dotPrefix) {
    prefix = "./";
  }
  let dirPart = "";
  if (spec.dirs.length > VACANT) {
    dirPart = `${Arr.join(spec.dirs, "/")}/`;
  }
  return `${prefix}${dirPart}${spec.file}`;
};

oracleProperty({
  id: "msch.workspace.mod-directories-valid",
  owns: ["src/workspace/mod-directories.ts#modDirectoriesOf"],
  law: {
    statement:
      "modDirectoriesOf maps each module path in hooks.json under hooks/ to its normalized parent directory ending with / and deduplicates preserving first-seen order.",
    authority: AUTHORITY,
    limits:
      "Evaluated on generated JSON objects with optional ./ prefixes and up to two nested directories.",
  },
  histories: {
    arbitrary: record({
      modules: array(moduleSpecArb, { minLength: LOWEST, maxLength: MAX_MODULES }),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => {
    const seen = new Set<string>();
    const directories: string[] = [];
    for (const spec of plan.modules) {
      const dir = expectedDirOf(spec.dirs);
      if (!seen.has(dir)) {
        seen.add(dir);
        directories.push(dir);
      }
    }
    return { directories };
  },
  driver: (plan, observe) => {
    const quoted = pipe(
      plan.modules,
      Arr.map((spec) => `"${modulePathOf(spec)}"`),
      Arr.join(", "),
    );
    const raw = `{ "modules": [${quoted}] }`;
    observe("directories", [...modDirectoriesOf(raw)]);
  },
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "directories",
      law: "normalized deduplicated mod directories",
      expected: expected.directories,
    }),
});

oracleProperty({
  id: "msch.workspace.mod-directories-invalid",
  owns: ["src/workspace/mod-directories.ts#modDirectoriesOf"],
  law: {
    statement:
      "modDirectoriesOf returns an empty array when the input is not valid JSON or lacks a string array modules field.",
    authority: AUTHORITY,
    limits: "Evaluated on representative malformed JSON and non-matching JSON structures.",
  },
  histories: {
    arbitrary: record({
      raw: constantFrom(...INVALID_INPUTS),
      whitespace: constantFrom("", " ", "\n"),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (): { readonly directories: readonly string[] } => ({ directories: [] }),
  driver: (plan, observe) => {
    const input = Str.concat(plan.whitespace)(plan.raw);
    observe("directories", [...modDirectoriesOf(input)]);
  },
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "directories",
      law: "empty directories on invalid hooks json",
      expected: expected.directories,
    }),
});
