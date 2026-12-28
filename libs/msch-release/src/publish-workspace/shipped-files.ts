import { Array as Arr, Option, String as Str, pipe } from "effect";

import type { LogEntry } from "./change-log.ts";
import { FILES_PART, ROOT, partsOf } from "./release-package.ts";

/** @hime5 msch.shipped-files.unshipped */
const UNSHIPPED_DIRS = new Set(["fixtures", "__tests__", "test", "tests"]);

/** @hime5 msch.shipped-files.unshipped-docs */
const UNSHIPPED_DOCS = new Set(["AGENTS.md", "CLAUDE.md", "CHANGELOG.md"]);

/** @internal */
export const isShipped = (file: string): boolean => {
  const parts = partsOf(file);
  const name = Option.getOrElse(Arr.last(parts), () => "");
  if (UNSHIPPED_DOCS.has(name)) {
    return false;
  }
  if (Str.includes(".test.")(name) && !Str.endsWith(".test.")(name)) {
    return false;
  }
  return !pipe(
    Arr.dropRight(parts, FILES_PART),
    Arr.some((segment) => UNSHIPPED_DIRS.has(segment)),
  );
};

/** @internal */
export const under =
  (paths: readonly string[]) =>
  (file: string): boolean =>
    pipe(
      paths,
      Arr.some((path) => path === ROOT || file === path || Str.startsWith(`${path}/`)(file)),
    );

/** @internal */
export const shippedMessages = (
  entries: readonly LogEntry[],
  paths: readonly string[],
): readonly string[] =>
  pipe(
    entries,
    Arr.filter(({ files }) =>
      pipe(
        files,
        Arr.some((file) => under(paths)(file) && isShipped(file)),
      ),
    ),
    Arr.map(({ message }) => message),
  );
