import { Array as Arr, pipe } from "effect";
import type { UserConfig } from "vite-plus";

import type { WorkspaceSettings } from "#/build-workspace-settings/index.ts";
import {
  alchemyRuntimeClassRules,
  decisionTestRules,
  exempt,
  lint as preset,
  tracedRules,
} from "#/define-lint-preset/index.ts";
import { modRules } from "#/workspace/index.ts";

type OxlintOverride = NonNullable<NonNullable<UserConfig["lint"]>["overrides"]>[number];

const oracleOverridesOf = (dir: string): readonly OxlintOverride[] => [
  {
    files: [`${dir}/src/**/*.{ts,tsx}`],
    rules: {
      "msch-oracle/no-test-exports-or-imports": "error",
    },
  },
  {
    files: [`${dir}/src/**/*.{ts,tsx}`],
    excludeFiles: [
      `${dir}/src/**/*.test.{ts,tsx}`,
      `${dir}/src/**/*.boundary.test.{ts,tsx}`,
      `${dir}/src/**/*.test.fixture.ts`,
    ],
    rules: {
      "msch-oracle/probe-form": "error",
    },
  },
  {
    files: [`${dir}/src/**/*.test.{ts,tsx}`],
    excludeFiles: [`${dir}/src/**/*.boundary.test.{ts,tsx}`],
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
    files: [`${dir}/src/**/*.boundary.test.{ts,tsx}`],
    rules: {
      "msch-oracle/require-boundary-witness": "error",
      "msch-oracle/no-disabled-oracle": "error",
    },
  },
];

/** @internal */
export const lintOf = (workspace: WorkspaceSettings): NonNullable<UserConfig["lint"]> => ({
  ...preset,
  ignorePatterns: exempt,
  overrides: [
    ...preset.overrides,
    {
      files: [...workspace.lint.shadcnUi],
      rules: { "react/jsx-props-no-spreading": "off" },
    },
    {
      files: [
        ...workspace.lint.publicEntries,
        ...workspace.lint.deployEntries,
        ...workspace.lint.siteEntries,
      ],
      rules: { "import/no-default-export": "off" },
    },
    {
      files: [
        ...workspace.lint.deployEntries,
        ...workspace.lint.siteEntries,
        "**/*.server.ts",
        "**/*.server.tsx",
      ],
      excludeFiles: ["**/*.test.ts", "**/*.test.tsx"],
      rules: tracedRules,
    },
    {
      files: [...workspace.lint.alchemyRuntimeClasses],
      rules: alchemyRuntimeClassRules,
    },
    { files: [...workspace.lint.mods], rules: modRules },
    ...workspace.lint.overrides,
    ...pipe(workspace.lint.oracles, Arr.flatMap(oracleOverridesOf)),
    { files: ["**/*.test.ts"], rules: decisionTestRules },
  ],
});
