import { isShipped } from "@r_masseater/msch-workspace/shipped-files";
import { Array as Arr, String as Str, pipe } from "effect";

import { ROOT } from "#/publish-workspace/release-package.ts";

import type { LogEntry } from "./change-log.ts";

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
