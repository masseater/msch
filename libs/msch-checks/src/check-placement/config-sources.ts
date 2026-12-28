import { baseName } from "@r_masseater/quinvaro";
import { Array as Arr, String as Str, pipe } from "effect";

/** @hime5 msch.config-sources.suffixes */
const CONFIG_SUFFIXES = [
  ".config.js",
  ".config.mjs",
  ".config.cjs",
  ".config.ts",
  ".config.mts",
  ".config.cts",
];

/** @internal */
export const isConfigSource = (name: string): boolean => {
  const base = baseName(name);
  return pipe(
    CONFIG_SUFFIXES,
    Arr.some((suffix) => Str.endsWith(suffix)(base)),
  );
};
