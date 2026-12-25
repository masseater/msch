import {
  CLOSURE_FILE,
  FINGERPRINT_FILE,
  INSTALLED_LOCK_FILE,
  INSTALL_STATE_FILE,
} from "#/locked-closure-paths.ts";

/** @hime5 msch.locked-inputs.negation */
const NEGATION = "!";

/** @hime5 msch.locked-inputs.lock-file */
const LOCK_FILE = "pnpm-lock.yaml";

/** @hime5 msch.locked-inputs.workspace-file */
const WORKSPACE_FILE = "pnpm-workspace.yaml";

/** @hime5 msch.locked-inputs.locked-input */
type LockedInput =
  | string
  | { readonly pattern: string; readonly base: "workspace" }
  | { readonly auto: true };

/** @hime5 msch.locked-inputs.locked-cache */
interface LockedCache {
  readonly input: LockedInput[];
}

const notInput = (file: string): LockedInput => ({
  pattern: `${NEGATION}${file}`,
  base: "workspace",
});

/** @hime5 msch.locked-inputs.locked */
const LOCKED: LockedCache = {
  input: [
    { auto: true },
    CLOSURE_FILE,
    notInput(FINGERPRINT_FILE),
    notInput(LOCK_FILE),
    notInput(INSTALLED_LOCK_FILE),
    notInput(INSTALL_STATE_FILE),
    notInput(WORKSPACE_FILE),
  ],
};

export const lockedCache = (): LockedCache => LOCKED;
