import { Effect } from "effect";

import { gitRepositoryWith } from "#/shared/lib/repository.test.support.ts";

import { workspaceSettings } from "./workspace-settings.ts";

const RULE_SETS = { traced: { "eslint/no-console": ["error", { allow: ["warn"] }] } };
const DEPENDENCY_SETS = { telemetry: ["@opentelemetry/sdk-trace-base"] };

const WORKSPACE = "packages:\n  - apps/*\n  - libs/*\n";
export const MANIFEST = `{ "name": "web", "imports": { "#/*": "./src/*" } }`;
export const VITE_CACHES = [
  { pattern: "!**/node_modules/.vite*", base: "workspace" },
  { pattern: "!**/node_modules/.vite*/**", base: "workspace" },
];
export const SHADCN = `{ "aliases": { "ui": "#/shared/ui" } }`;

export const settingsOf = Effect.fn("settingsOf")(function* settingsOf(
  files: Readonly<Record<string, string>>,
) {
  const root = yield* gitRepositoryWith({ "pnpm-workspace.yaml": WORKSPACE, ...files });
  return yield* Effect.promise(() =>
    workspaceSettings({ root, ruleSets: RULE_SETS, dependencySets: DEPENDENCY_SETS }),
  );
});
