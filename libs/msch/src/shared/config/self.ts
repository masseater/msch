import { String as Str, pipe } from "effect";

import manifest from "#package.json" with { type: "json" };
import renovatePreset from "#renovate.json" with { type: "json" };

/**
 * Prefix npm puts before a git repository URL.
 * @hime5 msch.self.git-prefix
 */
const GIT_PREFIX = /^git\+/u;

/**
 * Suffix of a git repository URL.
 * @hime5 msch.self.git-suffix
 */
const GIT_SUFFIX = /\.git$/u;

/**
 * Address GitHub repository URLs start with.
 * @hime5 msch.self.github
 */
const GITHUB = "https://github.com/";

/**
 * Package name msch is published under.
 * @hime5 msch.self.name
 */
export const SELF_NAME = manifest.name;

/**
 * Page msch links to as its home.
 * @hime5 msch.self.homepage
 */
export const SELF_HOMEPAGE = manifest.homepage;

/**
 * Directory of msch inside its repository.
 * @hime5 msch.self.directory
 */
const SELF_DIRECTORY = manifest.repository.directory;

/**
 * GitHub owner and name of the repository msch lives in.
 * @hime5 msch.self.repository
 */
export const SELF_REPOSITORY = pipe(
  manifest.repository.url,
  Str.replace(GIT_PREFIX, ""),
  Str.replace(GIT_SUFFIX, ""),
  Str.replace(GITHUB, ""),
);

/**
 * Renovate preset msch publishes, which every repository extends.
 * @hime5 msch.self.renovate-preset
 */
export const RENOVATE_PRESET = `github>${SELF_REPOSITORY}//${SELF_DIRECTORY}/renovate`;

/**
 * Settings of msch's Renovate preset, which repositories must not override.
 * @internal
 * @hime5 msch.self.renovate-preset-settings
 */
export const RENOVATE_PRESET_SETTINGS: Readonly<Record<string, unknown>> = renovatePreset;
