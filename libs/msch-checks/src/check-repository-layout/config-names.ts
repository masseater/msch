import { JSON_EXTENSION, VITE_CONFIG_FILE } from "@r_masseater/glossary";
import { JSONC_EXTENSION } from "@r_masseater/msch-vocabulary";
import { baseName, parent } from "@r_masseater/quinvaro";
import { String as Str } from "effect";

/** @hime5 msch.config-names.fallow-rc */
const FALLOW_RC_NAMES: ReadonlySet<string> = new Set([
  `.fallowrc${JSON_EXTENSION}`,
  `.fallowrc${JSONC_EXTENSION}`,
]);

/** @hime5 msch.config-names.vite-config */
const VITE_CONFIG_NAMES: ReadonlySet<string> = new Set([
  VITE_CONFIG_FILE,
  "vite.config.mts",
  "vite.config.cts",
]);

const isJsonFile = (name: string): boolean =>
  Str.endsWith(JSON_EXTENSION)(name) || Str.endsWith(JSONC_EXTENSION)(name);

export const isFallowConfig = (file: string): boolean => {
  const base = baseName(file);
  if (FALLOW_RC_NAMES.has(base)) {
    return true;
  }
  if (Str.startsWith("fallow-plugin-")(base) && isJsonFile(base)) {
    return true;
  }
  const dir = parent(file);
  return (dir === ".fallow/plugins" || Str.endsWith("/.fallow/plugins")(dir)) && isJsonFile(base);
};

export const isViteConfig = (file: string): boolean => VITE_CONFIG_NAMES.has(baseName(file));
