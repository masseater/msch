import { fileURLToPath } from "node:url";

import fu4 from "@r_masseater/fu4/package.json" with { type: "json" };
import wism from "@r_masseater/wism/package.json" with { type: "json" };
import y8 from "@r_masseater/y8/package.json" with { type: "json" };

const binOf = (bin: string, manifest: string): string =>
  fileURLToPath(new URL(bin, import.meta.resolve(manifest)));

/** @hime5 msch.tool-bins.tool-bins Installed paths of the y8, wism and fu4 commands that msch tasks run. @internal */
export const TOOL_BINS = {
  y8: binOf(y8.bin.y8, "@r_masseater/y8/package.json"),
  wism: binOf(wism.bin.wism, "@r_masseater/wism/package.json"),
  fu4: binOf(fu4.bin.fu4, "@r_masseater/fu4/package.json"),
} as const;
