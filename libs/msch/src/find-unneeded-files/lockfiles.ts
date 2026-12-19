import { baseName } from "@r_masseater/quinvaro";

import type { Listed } from "#/scanned-files.ts";

/** @hime5 msch.lockfiles.foreign-lockfile */
const FOREIGN_LOCKFILES = new Set([
  "package-lock.json",
  "npm-shrinkwrap.json",
  "yarn.lock",
  "bun.lock",
  "bun.lockb",
]);

export const unneededLockfile = ({ name }: Listed): boolean =>
  FOREIGN_LOCKFILES.has(baseName(name));
