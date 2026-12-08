import { join, parent } from "@r_masseater/path-kit";
import { Array as Arr, pipe } from "effect";

import type { Listed } from "#/shared/lib/scanned-files.ts";

/**
 * Lockfiles of package managers other than pnpm, which a pnpm repository should not keep.
 * @hime5 msch.lockfiles.foreign-lockfile
 */
const FOREIGN_LOCKFILE =
  /(?:^|\/)(?:package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|bun\.lockb?)$/u;

/**
 * Bun lockfile that Claude Code uses when it installs a plugin's dependencies.
 * @hime5 msch.lockfiles.plugin-lockfile
 */
const PLUGIN_LOCKFILE = /(?:^|\/)bun\.lock$/u;

/**
 * Manifest marking a directory as a Claude Code plugin.
 * @hime5 msch.lockfiles.plugin-manifest
 */
const PLUGIN_MANIFEST = ".claude-plugin/plugin.json";

/** Tells whether a bun lockfile sits beside a plugin manifest, where Claude Code needs it. */
const installedByClaudeCode =
  (present: readonly Listed[]) =>
  ({ name }: Listed): boolean =>
    PLUGIN_LOCKFILE.test(name) &&
    pipe(
      present,
      Arr.some((entry) => entry.name === join(parent(name))(PLUGIN_MANIFEST)),
    );

/**
 * Tells whether a file is a foreign lockfile that should be deleted, sparing the ones Claude Code
 * installs plugins with.
 */
export const unneededLockfile =
  (present: readonly Listed[]) =>
  (entry: Listed): boolean =>
    FOREIGN_LOCKFILE.test(entry.name) && !installedByClaudeCode(present)(entry);
