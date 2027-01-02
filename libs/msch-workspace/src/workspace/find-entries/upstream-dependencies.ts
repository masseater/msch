import { SCRIPT_EXTENSIONS } from "@r_masseater/glossary";
import { hasExtension, includesAny, segments } from "@r_masseater/quinvaro";
import { Array as Arr, Effect, pipe } from "effect";

import { packageNameOf } from "#/package-name/index.ts";
import { parseScript } from "#/parse-script/index.ts";

import type { Reading } from "./file-uses.ts";
import { textsIn } from "./launched-programs.ts";

/** @hime5 msch.upstream-dependencies.upstream-directory */
const UPSTREAM = "upstream";

const isScript = hasExtension(SCRIPT_EXTENSIONS);

/**
 * @hime5 msch.upstream-dependencies.reading
 * @internal
 */
export const upstreamImports: Reading = {
  covers: (file) => isScript(file) && Arr.contains(segments(file), UPSTREAM),
  mayName: ({ declared }) => includesAny(declared),
  namesIn: ({ file, text }) =>
    parseScript(file, text).pipe(
      Effect.orDie,
      Effect.map(({ program }) => pipe(textsIn(program), Arr.map(packageNameOf))),
    ),
};
