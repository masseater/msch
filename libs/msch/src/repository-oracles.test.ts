import { Array as Arr, Option, Predicate, Record as Rec, String as Str, pipe } from "effect";
import type { OxlintOverride } from "vite-plus/lint";
import { describe, expect, it } from "vite-plus/test";

import { WORKSPACE } from "./repository-config.test.support.ts";
import { configOf } from "./repository-config.ts";
import type { CargoInputs } from "./repository-tasks.ts";

/** @hime5 msch.test.repository-oracles.no-cargo */
const NO_CARGO = Option.none<CargoInputs>();

/** @hime5 msch.test.repository-oracles.units */
const UNITS = [{ name: ".", paths: ["README.md"] }];

/** @hime5 msch.test.repository-oracles.no-compat */
const NO_COMPAT = { workspaces: [], inCi: false };

/** @hime5 msch.test.repository-oracles.expected-overrides */
const EXPECTED_OVERRIDES = [
  {
    files: ["libs/kit/src/**/*.{ts,tsx}"],
    rules: {
      "msch-oracle/no-test-exports-or-imports": "error",
    },
  },
  {
    files: ["libs/kit/src/**/*.{ts,tsx}"],
    excludeFiles: ["libs/kit/src/**/*.test.{ts,tsx}", "libs/kit/src/**/*.boundary.test.{ts,tsx}"],
    rules: {
      "msch-oracle/probe-form": "error",
    },
  },
  {
    files: ["libs/kit/src/**/*.test.{ts,tsx}"],
    excludeFiles: ["libs/kit/src/**/*.boundary.test.{ts,tsx}"],
    rules: {
      "msch-oracle/oracle-file-only": "error",
      "msch-oracle/no-disabled-oracle": "error",
      "msch-oracle/pure-oracle-slots": "error",
      "msch-oracle/no-production-in-oracle-slots": "error",
      "msch-oracle/no-tautological-check": "error",
      "msch-oracle/replayable-seed": "error",
    },
  },
  {
    files: ["libs/kit/src/**/*.boundary.test.{ts,tsx}"],
    rules: {
      "msch-oracle/require-boundary-witness": "error",
      "msch-oracle/no-disabled-oracle": "error",
    },
  },
];

const overridesOf = (oracles: readonly string[]): readonly OxlintOverride[] => {
  const built = configOf({
    workspace: { ...WORKSPACE, lint: { ...WORKSPACE.lint, oracles } },
    cargo: NO_CARGO,
    units: UNITS,
    compat: NO_COMPAT,
    treeShaking: [],
  });
  return pipe(
    Option.fromNullishOr(built.lint),
    Option.flatMap(({ overrides }) => Option.fromNullishOr(overrides)),
    Option.getOrElse((): readonly OxlintOverride[] => []),
  );
};

const hasOracleRule = (rules: unknown): boolean =>
  Predicate.isReadonlyObject(rules) &&
  pipe(Rec.keys(rules), Arr.some(Str.startsWith("msch-oracle/")));

describe("repositoryConfig msch.oracles", () => {
  it("injects no msch-oracle overrides when no workspace opts in", () => {
    const oracleOverrides = pipe(
      overridesOf([]),
      Arr.filter(({ rules }) => hasOracleRule(rules)),
    );

    expect(oracleOverrides).toStrictEqual([]);
  });

  it("injects the four msch-oracle overrides only for each opted-in workspace", () => {
    expect(overridesOf(["libs/kit"])).toStrictEqual(expect.arrayContaining(EXPECTED_OVERRIDES));
  });
});
