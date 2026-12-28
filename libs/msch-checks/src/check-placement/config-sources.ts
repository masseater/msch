import { SCRIPT_EXTENSIONS } from "@r_masseater/glossary";
import { baseName } from "@r_masseater/quinvaro";
import { Array as Arr, String as Str, pipe } from "effect";

/** @hime5 msch.config-sources.suffixes */
const CONFIG_SUFFIXES: readonly string[] = pipe(
  SCRIPT_EXTENSIONS,
  Arr.filter((ext) => !Str.endsWith("x")(ext)),
  Arr.map((ext) => `.config${ext}`),
);

/** @internal */
export const isConfigSource = (name: string): boolean => {
  const base = baseName(name);
  return pipe(
    CONFIG_SUFFIXES,
    Arr.some((suffix) => Str.endsWith(suffix)(base)),
  );
};
