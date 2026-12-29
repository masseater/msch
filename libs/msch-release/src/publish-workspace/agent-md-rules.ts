import manifest from "@r_masseater/agent-md-rules/package.json" with { type: "json" };
import { findPackageJson } from "@r_masseater/pnpm-files/node";
import { Option, pipe } from "effect";
import { dirname, join } from "pathe";

/**
 * @hime5 msch.agent-md-rules.bin-path
 * @internal
 */
export const AGENT_MD_RULES_BIN = pipe(
  findPackageJson(manifest.name, import.meta.url),
  Option.map((file) => join(dirname(file), manifest.bin["agent-md-rules"])),
  Option.getOrThrow,
);
