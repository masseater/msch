import { CLOSURE_FILE, FINGERPRINT_FILE, LOCK_FILE } from "#/shared/lib/locked-closure-paths.ts";

/**
 * Prefix that excludes a pattern from a task cache input.
 * @hime5 msch.locked-inputs.negation
 */
const NEGATION = "!";

/**
 * pnpm's copy of the lockfile inside node_modules, kept out of cache inputs because installs
 * rewrite it.
 * @hime5 msch.locked-inputs.installed-lock-file
 */
const INSTALLED_LOCK_FILE = "node_modules/.pnpm/lock.yaml";

/**
 * pnpm workspace manifest, kept out of cache inputs because the locked closure already covers it.
 * @hime5 msch.locked-inputs.workspace-file
 */
const WORKSPACE_FILE = "pnpm-workspace.yaml";

/** One cache input entry: a path, a workspace-relative pattern, or automatic tracking. */
export type LockedInput =
  | string
  | { readonly pattern: string; readonly base: "workspace" }
  | { readonly auto: true };

/** Cache settings of a task keyed on the locked dependency closure. */
export interface LockedCache {
  readonly input: LockedInput[];
}

/** Excludes a workspace-relative file from a task's cache inputs. */
const notInput = (file: string): LockedInput => ({
  pattern: `${NEGATION}${file}`,
  base: "workspace",
});

/**
 * Cache inputs that key a task on the locked closure file instead of the lockfiles it is derived
 * from.
 * @hime5 msch.locked-inputs.locked
 */
export const LOCKED: LockedCache = {
  input: [
    { auto: true },
    CLOSURE_FILE,
    notInput(FINGERPRINT_FILE),
    notInput(LOCK_FILE),
    notInput(INSTALLED_LOCK_FILE),
    notInput(WORKSPACE_FILE),
  ],
};
