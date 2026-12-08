import { CLOSURE_FILE, FINGERPRINT_FILE, LOCK_FILE } from "#/shared/lib/locked-closure-paths.ts";

/** @hime5 msch.locked-inputs.negation Prefix that excludes a pattern from a task cache input. */
const NEGATION = "!";

/** @hime5 msch.locked-inputs.installed-lock-file pnpm's copy of the lockfile inside node_modules, kept out of cache inputs because installs rewrite it. */
const INSTALLED_LOCK_FILE = "node_modules/.pnpm/lock.yaml";

/** @hime5 msch.locked-inputs.workspace-file pnpm workspace manifest, kept out of cache inputs because the locked closure already covers it. */
const WORKSPACE_FILE = "pnpm-workspace.yaml";

export type LockedInput =
  | string
  | { readonly pattern: string; readonly base: "workspace" }
  | { readonly auto: true };

export interface LockedCache {
  readonly input: LockedInput[];
}

const notInput = (file: string): LockedInput => ({
  pattern: `${NEGATION}${file}`,
  base: "workspace",
});

/** @hime5 msch.locked-inputs.locked Cache inputs that key a task on the locked closure file instead of the lockfiles it is derived from. */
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
