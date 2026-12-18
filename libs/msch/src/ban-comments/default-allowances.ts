import { CONCEPT_DISTINCT_TAG, CONCEPT_TAG } from "@r_masseater/hime5/tool-name";

import { WORKSPACE_SECTIONS } from "#/check-upstream-exits/index.ts";

import { TagValueKind } from "./comment-allowances.ts";
import type { Allowance } from "./comment-allowances.ts";

/** @hime5 msch.default-allowances.typescript-files */
const TYPESCRIPT = ["**/*.{ts,tsx,mts,cts}"];

/** @hime5 msch.default-allowances.stability-levels */
const STABILITY_LEVELS = ["experimental", "unstable"];

/** @hime5 msch.default-allowances.exit-field */
const EXIT_FIELD = "exit";

/** @hime5 msch.default-allowances.allow */
export const DEFAULT_ALLOWANCES: readonly Allowance[] = [
  { files: TYPESCRIPT, above: "value-const", tag: CONCEPT_TAG, value: TagValueKind.enums.id },
  { files: TYPESCRIPT, above: "underived-type", tag: CONCEPT_TAG, value: TagValueKind.enums.id },
  {
    files: TYPESCRIPT,
    above: "value-const",
    tag: CONCEPT_DISTINCT_TAG,
    value: TagValueKind.enums.text,
  },
  {
    files: TYPESCRIPT,
    above: "underived-type",
    tag: CONCEPT_DISTINCT_TAG,
    value: TagValueKind.enums.text,
  },
  { files: TYPESCRIPT, above: "export", tag: "internal" },
  { files: TYPESCRIPT, above: "export", tag: "stability", value: STABILITY_LEVELS },
  { files: ["**/*"], hashbang: true },
  { files: [".github/**/*.{yml,yaml}"], after: "uses", version: true },
  { files: ["pnpm-workspace.yaml"], within: WORKSPACE_SECTIONS, field: EXIT_FIELD },
  { files: ["Cargo.toml"], within: ["patch"], field: EXIT_FIELD },
];
