import type { collectWorkspaceSettings } from "@r_masseater/msch-checks/build-workspace-settings";
import { INSTALLED_LOCK_FILE, USAGE_SPOOL } from "@r_masseater/msch-vocabulary";
import { matcher } from "@r_masseater/quinvaro/glob";
import { Array as Arr, String as Str, pipe } from "effect";
import type { Effect } from "effect";

import { CHANGED_RUN_MARK } from "#/changed-run-mark/index.ts";
import type { TaskInputs } from "#/repository-config/unit-tasks/index.ts";

type WorkspaceSettings = Effect.Success<ReturnType<typeof collectWorkspaceSettings>>;

/** @hime5 msch.check-inputs.named-by-tests */
const NAMED_BY_TESTS = [INSTALLED_LOCK_FILE, CHANGED_RUN_MARK];

/** @hime5 msch.check-inputs.not-inputs */
const NOT_INPUTS = [
  "!node_modules/.pnpm-store",
  "!node_modules/.pnpm-store/**",
  "!node_modules/.tmp",
  "!node_modules/.tmp/**",
  "!target/**",
  "!node_modules/.vitest-cache/**",
  "!node_modules/.cache/**",
  "!**/node_modules/.cache/**",
  `!${USAGE_SPOOL}`,
  `!${USAGE_SPOOL}/**`,
];

/** @hime5 msch.check-inputs.tool-caches */
const TOOL_CACHES = [
  `!${CHANGED_RUN_MARK}`,
  "!.fallow",
  "!.fallow/**",
  "!**/node_modules/.vite*/**",
  "!**/node_modules/**/dist/**",
];

/** @hime5 msch.check-inputs.contents */
const CONTENTS = "/**";

/** @hime5 msch.check-inputs.exclusion */
const EXCLUSION = "!";

type Ignored = WorkspaceSettings["ignoredDirectories"];

const hidesNone =
  (names: readonly string[]) =>
  ({ pattern }: Ignored[number]): boolean => {
    const isHidden = matcher([Str.slice(EXCLUSION.length)(pattern)]);
    return !pipe(names, Arr.some(isHidden));
  };

/** @internal */
export const checkInputsOf = (ignored: Ignored): Readonly<TaskInputs> => [
  { auto: true },
  INSTALLED_LOCK_FILE,
  ...pipe(
    ignored,
    Arr.filter(({ pattern }) => !Str.endsWith(CONTENTS)(pattern)),
  ),
  ...NOT_INPUTS,
  ...TOOL_CACHES,
];

/** @internal */
export const testInputsOf = (ignored: Ignored): Readonly<TaskInputs> => [
  { auto: true },
  ...NAMED_BY_TESTS,
  ...pipe(ignored, Arr.filter(hidesNone(NAMED_BY_TESTS))),
  ...NOT_INPUTS,
];
