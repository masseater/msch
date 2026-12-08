import { gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect } from "effect";

import { workspaceSettings } from "./workspace-settings.ts";

/**
 * pnpm workspace layout with apps and libs that the settings fixtures share.
 * @hime5 msch.workspace-settings.fixture.workspace
 */
const WORKSPACE = "packages:\n  - apps/*\n  - libs/*\n";

/**
 * Manifest of the web app fixture, with the subpath import that maps the source directory.
 * @hime5 msch.workspace-settings.fixture.manifest
 */
export const MANIFEST = `{ "name": "web", "imports": { "#/*": "./src/*" } }`;

/**
 * Ignore patterns that every workspace gets for the caches Vite writes under node_modules.
 * @hime5 msch.workspace-settings.fixture.vite-caches
 */
export const VITE_CACHES = [
  { pattern: "!**/node_modules/.vite*", base: "workspace" },
  { pattern: "!**/node_modules/.vite*/**", base: "workspace" },
];

/**
 * shadcn components.json of the fixture app, pointing its ui alias at the shared ui layer.
 * @hime5 msch.workspace-settings.fixture.shadcn
 */
export const SHADCN = `{ "aliases": { "ui": "#/shared/ui" } }`;

/** Builds a git repository from the given files and reads its workspace settings. */
export const settingsOf = Effect.fn("settingsOf")(function* settingsOf(
  files: Readonly<Record<string, string>>,
) {
  const root = yield* gitRepositoryWith({ "pnpm-workspace.yaml": WORKSPACE, ...files });
  return yield* Effect.promise(() => workspaceSettings({ root }));
});
