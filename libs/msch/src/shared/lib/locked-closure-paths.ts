/**
 * Lockfile the dependency closures are computed from.
 * @hime5 msch.locked-closure-paths.lock-file
 */
export const LOCK_FILE = "pnpm-lock.yaml";

/**
 * File in each workspace that lists what it really installs, for caches to key on.
 * @hime5 msch.locked-closure-paths.closure-file
 */
export const CLOSURE_FILE = "node_modules/.cache/msch/locked-inputs.lock";

/**
 * File that records which lockfile the closure files were written from.
 * @hime5 msch.locked-closure-paths.fingerprint-file
 */
export const FINGERPRINT_FILE = "node_modules/.cache/msch/locked-inputs.fingerprint";
