import { VITE_CONFIG_FILE } from "@r_masseater/glossary";
import { baseName } from "@r_masseater/quinvaro";

/** @hime5 msch.config-names.vite-config */
const VITE_CONFIG_NAMES: ReadonlySet<string> = new Set([
  VITE_CONFIG_FILE,
  "vite.config.mts",
  "vite.config.cts",
]);

export const isViteConfig = (file: string): boolean => VITE_CONFIG_NAMES.has(baseName(file));
