import { fileURLToPath } from "node:url";

import type { UserConfig } from "vite-plus";

type JsPlugin = NonNullable<NonNullable<UserConfig["lint"]>["jsPlugins"]>[number];

/** @hime5 msch.lint-plugins.specifiers */
const SPECIFIERS = {
  "baseline-js": "@r_masseater/msch/baseline-rules",
  drizzle: "@r_masseater/oxlint-typed-rules-drizzle",
  "msch-lint": "@r_masseater/msch/lint-rules",
  "msch-oracle": "@r_masseater/msch/oracle-rules",
  stack: "@r_masseater/msch/decision-rules",
  "vite-plus": "vite-plus/oxlint-plugin",
} as const;

export const jsPlugin = (name: keyof typeof SPECIFIERS): JsPlugin => ({
  name,
  specifier: fileURLToPath(import.meta.resolve(SPECIFIERS[name])),
});
