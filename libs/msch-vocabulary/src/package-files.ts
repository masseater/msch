/** @hime5 msch.package-files.pnpm-lock */
export const PNPM_LOCK_FILE = "pnpm-lock.yaml";

/** @hime5 msch.package-files.npmrc */
export const NPMRC_FILE = ".npmrc";

/** @hime5 msch.package-files.changelog */
export const CHANGELOG_FILE = "CHANGELOG.md";

/** @hime5 msch.package-files.readme */
export const README_FILE = "README.md";

/** @hime5 msch.package-files.architecture */
export const ARCHITECTURE_FILE = "ARCHITECTURE.md";

/** @hime5 msch.package-files.patches */
export const PATCHES_DIRECTORY = "patches";

/** @hime5 msch.package-files.toml-extension */
export const TOML_EXTENSION = ".toml";

/** @hime5 msch.package-files.specifier-protocol */
export const SPECIFIER_PROTOCOL = {
  catalog: "catalog:",
  workspace: "workspace:",
  link: "link:",
  file: "file:",
} as const;

/** @hime5 msch.package-files.vp-subcommand */
export const VP_SUBCOMMAND = { build: "build", pack: "pack", test: "test" } as const;

/** @hime5 msch.package-files.foundation-package */
export const FOUNDATION_PACKAGE = {
  effect: "effect",
  fastCheck: "fast-check",
  oracles: "@tanstack/oracles",
} as const;
