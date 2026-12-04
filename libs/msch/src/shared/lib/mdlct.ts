import { fileURLToPath } from "node:url";

import manifest from "@r_masseater/mdlct/package.json" with { type: "json" };

/** @internal */
export const MDLCT_BIN = fileURLToPath(
  new URL(manifest.bin.mdlct, import.meta.resolve("@r_masseater/mdlct/package.json")),
);
