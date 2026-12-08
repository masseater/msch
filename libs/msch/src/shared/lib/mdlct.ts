import { fileURLToPath } from "node:url";

import manifest from "@r_masseater/mdlct/package.json" with { type: "json" };

/** @hime5 msch.mdlct.bin-path Absolute path of the installed mdlct executable, resolved from its package manifest so msch can spawn it. @internal */
export const MDLCT_BIN = fileURLToPath(
  new URL(manifest.bin.mdlct, import.meta.resolve("@r_masseater/mdlct/package.json")),
);
