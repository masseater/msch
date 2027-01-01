import { fileURLToPath } from "node:url";
import { getCallSites } from "node:util";

import { Array as Arr, Option, String as Str, pipe } from "effect";
import { dirname } from "pathe";

/** @hime5 msch.config-root.file-protocol */
const FILE_PROTOCOL = "file://";

/** @hime5 msch.config-root.installed */
const INSTALLED = "/node_modules/.vite";

/** @hime5 msch.config-root.start */
const START = 0;

const pathOf = (script: string): string => {
  if (Str.startsWith(FILE_PROTOCOL)(script)) {
    return fileURLToPath(script);
  }
  return script;
};

const directoryOf = (file: string): string =>
  pipe(
    Str.lastIndexOf(INSTALLED)(file),
    Option.match({
      onNone: () => dirname(file),
      onSome: (end) => Str.slice(START, end)(file),
    }),
  );

/** @internal */
export const callerDirectory = (own: readonly string[]): string =>
  pipe(
    getCallSites(),
    Arr.map(({ scriptName }) => pathOf(scriptName)),
    Arr.findFirst(
      (file) => Str.startsWith("/")(file) && !Arr.contains([import.meta.filename, ...own], file),
    ),
    Option.map(directoryOf),
    Option.getOrElse(() => process.cwd()),
  );
