import { conceptDistinctTag, conceptTag } from "@r_masseater/hime5/tool-name";
import {
  CARGO_TOML_FILE,
  DEVIATION_SECTION,
  WORKSPACE_SECTIONS,
} from "@r_masseater/msch-vocabulary";

import { TagValueKind } from "./comment-allowances.ts";
import type { Allowance } from "./comment-allowances.ts";
import { DECLARATION_PLACE } from "./declaration-places.ts";

/** @hime5 msch.default-allowances.typescript-files */
const TYPESCRIPT = ["**/*.{ts,tsx,mts,cts}"];

/** @hime5 msch.default-allowances.stability-levels */
const STABILITY_LEVELS = ["experimental", "unstable"];

/** @hime5 msch.default-allowances.exit-field */
const EXIT_FIELD = "exit";

/** @hime5 msch.default-allowances.allow */
export const DEFAULT_ALLOWANCES: readonly Allowance[] = [
  {
    files: TYPESCRIPT,
    above: DECLARATION_PLACE.valueConst,
    tag: conceptTag(),
    value: TagValueKind.enums.id,
  },
  {
    files: TYPESCRIPT,
    above: DECLARATION_PLACE.underivedType,
    tag: conceptTag(),
    value: TagValueKind.enums.id,
  },
  {
    files: TYPESCRIPT,
    above: DECLARATION_PLACE.valueConst,
    tag: conceptDistinctTag(),
    value: TagValueKind.enums.text,
  },
  {
    files: TYPESCRIPT,
    above: DECLARATION_PLACE.underivedType,
    tag: conceptDistinctTag(),
    value: TagValueKind.enums.text,
  },
  { files: TYPESCRIPT, above: DECLARATION_PLACE.export, tag: "internal" },
  {
    files: TYPESCRIPT,
    above: DECLARATION_PLACE.export,
    tag: "stability",
    value: STABILITY_LEVELS,
  },
  { files: ["**/*"], hashbang: true },
  { files: [".github/**/*.{yml,yaml}"], after: "uses", version: true },
  { files: ["pnpm-workspace.yaml"], within: WORKSPACE_SECTIONS, field: EXIT_FIELD },
  { files: ["**/*.sql"], text: "> statement-breakpoint" },
  { files: [CARGO_TOML_FILE], within: [DEVIATION_SECTION.patch], field: EXIT_FIELD },
];
