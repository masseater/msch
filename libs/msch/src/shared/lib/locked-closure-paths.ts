/** @hime5 msch.locked-closure-paths.lock-file Lockfile the dependency closures are computed from. */
export const LOCK_FILE = "pnpm-lock.yaml";

/** @hime5 msch.locked-closure-paths.closure-file File in each workspace that lists what it really installs, for caches to key on. */
export const CLOSURE_FILE = "node_modules/.cache/msch/locked-inputs.lock";

/** @hime5 msch.locked-closure-paths.fingerprint-file File that records which lockfile the closure files were written from. */
export const FINGERPRINT_FILE = "node_modules/.cache/msch/locked-inputs.fingerprint";
