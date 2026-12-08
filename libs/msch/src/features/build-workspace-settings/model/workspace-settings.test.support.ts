import { gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect } from "effect";

import { workspaceSettings } from "./workspace-settings.ts";

/** @hime5 msch.workspace-settings.fixture.workspace pnpm workspace layout with apps and libs that the settings fixtures share. */
const WORKSPACE = "packages:\n  - apps/*\n  - libs/*\n";

/** @hime5 msch.workspace-settings.fixture.manifest Manifest of the web app fixture, with the subpath import that maps the source directory. */
export const MANIFEST = `{ "name": "web", "imports": { "#/*": "./src/*" } }`;

/** @hime5 msch.workspace-settings.fixture.vite-caches Ignore patterns that every workspace gets for the caches Vite writes under node_modules. */
export const VITE_CACHES = [
  { pattern: "!**/node_modules/.vite*", base: "workspace" },
  { pattern: "!**/node_modules/.vite*/**", base: "workspace" },
];

/** @hime5 msch.workspace-settings.fixture.shadcn shadcn components.json of the fixture app, pointing its ui alias at the shared ui layer. */
export const SHADCN = `{ "aliases": { "ui": "#/shared/ui" } }`;

export const settingsOf = Effect.fn("settingsOf")(function* settingsOf(
  files: Readonly<Record<string, string>>,
) {
  const root = yield* gitRepositoryWith({ "pnpm-workspace.yaml": WORKSPACE, ...files });
  return yield* Effect.promise(() => workspaceSettings({ root }));
});
