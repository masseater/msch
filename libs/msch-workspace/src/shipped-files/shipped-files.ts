import { AGENTS_FILE, CLAUDE_FILE } from "@r_masseater/glossary";
import { CHANGELOG_FILE } from "@r_masseater/msch-vocabulary";
import { baseName } from "@r_masseater/quinvaro";
import { Array as Arr, String as Str, pipe } from "effect";

/** @hime5 msch.shipped-files.file-name */
const FILE_NAME = 1;

/** @hime5 msch.shipped-files.unshipped */
const UNSHIPPED_DIRS = new Set(["fixtures", "__tests__", "test", "tests"]);

/** @hime5 msch.shipped-files.unshipped-docs */
const UNSHIPPED_DOCS: ReadonlySet<string> = new Set([AGENTS_FILE, CLAUDE_FILE, CHANGELOG_FILE]);

export const isShipped = (file: string): boolean => {
  const name = baseName(file);
  if (UNSHIPPED_DOCS.has(name)) {
    return false;
  }
  if (Str.includes(".test.")(name) && !Str.endsWith(".test.")(name)) {
    return false;
  }
  return !pipe(
    Str.split(file, "/"),
    Arr.dropRight(FILE_NAME),
    Arr.some((segment) => UNSHIPPED_DIRS.has(segment)),
  );
};
