import { gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect } from "effect";

import { workspaceSettings } from "./workspace-settings.ts";

/** @hime5 msch.workspace-settings.fixture.workspace */
const WORKSPACE = "packages:\n  - apps/*\n  - libs/*\n";

/** @hime5 msch.workspace-settings.fixture.manifest */
export const MANIFEST = `{ "name": "web", "imports": { "#/*": "./src/*" } }`;

/** @hime5 msch.workspace-settings.fixture.vite-caches */
export const VITE_CACHES = [
  { pattern: "!**/node_modules/.vite*", base: "workspace" },
  { pattern: "!**/node_modules/.vite*/**", base: "workspace" },
];

/** @hime5 msch.workspace-settings.fixture.shadcn */
export const SHADCN = `{ "aliases": { "ui": "#/shared/ui" } }`;

export const settingsOf = Effect.fn("settingsOf")(function* settingsOf(
  files: Readonly<Record<string, string>>,
) {
  const root = yield* gitRepositoryWith({ "pnpm-workspace.yaml": WORKSPACE, ...files });
  return yield* Effect.promise(() => workspaceSettings({ root }));
});
