import { definePreset } from "@r_masseater/vpa-presets";

/** @hime5 msch.presets.oracles.sources */
const SOURCES = ["src/**/*.{ts,tsx}"];

/** @hime5 msch.presets.oracles.boundary-tests */
const BOUNDARY_TESTS = ["src/**/*.boundary.test.{ts,tsx}"];

/** @hime5 msch.presets.oracles.tests */
const TESTS = ["src/**/*.test.{ts,tsx}"];

/** @hime5 msch.presets.oracles */
export const oracles = definePreset({
  reason: "テストは、実装と別に書いた法則と比べる",
  parts: {
    lint: {
      overrides: [
        { files: SOURCES, rules: { "msch-oracle/no-test-exports-or-imports": "error" } },
        {
          files: SOURCES,
          excludeFiles: [...TESTS, ...BOUNDARY_TESTS, "src/**/*.test.fixture.ts"],
          rules: { "msch-oracle/probe-form": "error" },
        },
        {
          files: TESTS,
          excludeFiles: BOUNDARY_TESTS,
          rules: {
            "msch-oracle/oracle-file-only": "error",
            "msch-oracle/no-disabled-oracle": "error",
            "msch-oracle/pure-oracle-slots": "error",
            "msch-oracle/no-production-in-oracle-slots": "error",
            "msch-oracle/no-boundary-in-oracle-test": "error",
            "msch-oracle/no-tautological-check": "error",
            "msch-oracle/replayable-seed": "error",
          },
        },
        {
          files: BOUNDARY_TESTS,
          rules: {
            "msch-oracle/require-boundary-witness": "error",
            "msch-oracle/no-disabled-oracle": "error",
          },
        },
      ],
    },
  },
});
