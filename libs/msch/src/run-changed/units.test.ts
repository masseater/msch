import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Option, Order, Record as Rec, pipe } from "effect";
import { shuffledSubarray } from "fast-check";

import { ROOT_UNIT, unitsWith } from "./units.ts";

/** @hime5 msch.test.units.runs */
const RUNS = 100;

/** @hime5 msch.test.units.names */
const NAMES = ["libs/member", "tools"] as const;

/** @hime5 msch.test.units.root-path-of */
const ROOT_PATH_OF = {
  ".github/renovate.json": Option.some(".github"),
  ".github/workflows/verify.yml": Option.some(".github"),
  "AGENTS.md": Option.some("AGENTS.md"),
  "libs/README.md": Option.some("libs/README.md"),
  "libs/member/src/index.ts": Option.none<string>(),
  "scripts/build.ts": Option.some("scripts"),
  "tools/package.json": Option.none<string>(),
  "vite.config.ts": Option.some("vite.config.ts"),
} as const;

const observedPaths = (observations: readonly Observation[]): readonly unknown[] =>
  pipe(
    observations,
    Arr.map(({ value }) => value),
  );

oracleProperty({
  id: "msch.run-changed.root-paths",
  owns: ["src/run-changed/units.ts#unitsWith"],
  law: {
    statement:
      "The paths of the root unit follow from which files Git lists, not from the order in which it lists them: git add moves a file from the untracked files to the tracked ones, and the paths are the arguments of the cached check of the root.",
    authority:
      "the 2026-12-25 finding that check:. ran again after git add of a file it had checked",
    limits: "Evaluated on any subset, in any order, of eight files around two workspaces.",
  },
  histories: {
    arbitrary: shuffledSubarray(Rec.keys(ROOT_PATH_OF)),
    runs: RUNS,
    fixedSeeds: [RUNS],
  },
  model: (listed) =>
    pipe(
      listed,
      Arr.map((file) => ROOT_PATH_OF[file]),
      Arr.getSomes,
      Arr.dedupe,
      Arr.sortBy(Order.String),
    ),
  driver: (listed, observe) => {
    const units = unitsWith({ names: NAMES, listed }, {});
    for (const { name, paths } of units) {
      if (name === ROOT_UNIT) {
        observe("paths", paths);
      }
    }
  },
  check: (_listed, observations, expected) =>
    differs("paths", "the paths of the root unit", observedPaths(observations), [expected]) ?? pass,
});
