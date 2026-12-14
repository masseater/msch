import manifest from "@r_masseater/mdlct/package.json" with { type: "json" };
import { findPackageJson } from "@r_masseater/node-repo/kestrion/node";
import { Option, pipe } from "effect";
import { dirname, join } from "pathe";

/**
 * @hime5 msch.mdlct.bin-path
 * @internal
 */
export const MDLCT_BIN = pipe(
  findPackageJson(manifest.name, import.meta.url),
  Option.map((file) => join(dirname(file), manifest.bin.mdlct)),
  Option.getOrThrow,
);
