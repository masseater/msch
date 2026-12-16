import { baseName, join, parent } from "@r_masseater/quinvaro/path";
import { Array as Arr, pipe } from "effect";

import type { Listed } from "#/scanned-files.ts";

/** @hime5 msch.lockfiles.foreign-lockfile */
const FOREIGN_LOCKFILES = new Set([
  "package-lock.json",
  "npm-shrinkwrap.json",
  "yarn.lock",
  "bun.lock",
  "bun.lockb",
]);

/** @hime5 msch.lockfiles.plugin-lockfile */
const PLUGIN_LOCKFILE = "bun.lock";

/** @hime5 msch.lockfiles.plugin-manifest */
const PLUGIN_MANIFEST = ".claude-plugin/plugin.json";

const installedByClaudeCode =
  (present: readonly Listed[]) =>
  ({ name }: Listed): boolean =>
    baseName(name) === PLUGIN_LOCKFILE &&
    pipe(
      present,
      Arr.some((entry) => entry.name === join(parent(name))(PLUGIN_MANIFEST)),
    );

export const unneededLockfile =
  (present: readonly Listed[]) =>
  (entry: Listed): boolean =>
    FOREIGN_LOCKFILES.has(baseName(entry.name)) && !installedByClaudeCode(present)(entry);
