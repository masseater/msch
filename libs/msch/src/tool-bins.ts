import fu4 from "@r_masseater/fu4/package.json" with { type: "json" };
import { findPackageJson } from "@r_masseater/node-repo/kestrion/node";
import wism from "@r_masseater/wism/package.json" with { type: "json" };
import y8 from "@r_masseater/y8/package.json" with { type: "json" };
import { Option, pipe } from "effect";
import { dirname, join } from "pathe";

const binOf = (bin: string, name: string): string =>
  pipe(
    findPackageJson(name, import.meta.url),
    Option.map((file) => join(dirname(file), bin)),
    Option.getOrThrow,
  );

/**
 * @hime5 msch.tool-bins.tool-bins
 * @internal
 */
export const TOOL_BINS = {
  y8: binOf(y8.bin.y8, y8.name),
  wism: binOf(wism.bin.wism, wism.name),
  fu4: binOf(fu4.bin.fu4, fu4.name),
} as const;
