import { String as Str, pipe } from "effect";

import manifest from "#package.json" with { type: "json" };
import renovatePreset from "#renovate.json" with { type: "json" };

/** @hime5 msch.self.git-prefix */
const GIT_PREFIX = /^git\+/u;

/** @hime5 msch.self.git-suffix */
const GIT_SUFFIX = /\.git$/u;

/** @hime5 msch.self.github */
const GITHUB = "https://github.com/";

/** @hime5 msch.self.name */
export const SELF_NAME = manifest.name;

/** @hime5 msch.self.homepage */
export const SELF_HOMEPAGE = manifest.homepage;

/** @hime5 msch.self.directory */
const SELF_DIRECTORY = manifest.repository.directory;

/** @hime5 msch.self.repository */
export const SELF_REPOSITORY = pipe(
  manifest.repository.url,
  Str.replace(GIT_PREFIX, ""),
  Str.replace(GIT_SUFFIX, ""),
  Str.replace(GITHUB, ""),
);

/** @hime5 msch.self.renovate-preset */
export const RENOVATE_PRESET = `github>${SELF_REPOSITORY}//${SELF_DIRECTORY}/renovate`;

/**
 * @hime5 msch.self.renovate-preset-settings
 * @internal
 */
export const RENOVATE_PRESET_SETTINGS: Readonly<Record<string, unknown>> = renovatePreset;
