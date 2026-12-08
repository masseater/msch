import { String as Str, pipe } from "effect";

import manifest from "#package.json" with { type: "json" };
import renovatePreset from "#renovate.json" with { type: "json" };

/** @hime5 msch.self.git-prefix Prefix npm puts before a git repository URL. */
const GIT_PREFIX = /^git\+/u;

/** @hime5 msch.self.git-suffix Suffix of a git repository URL. */
const GIT_SUFFIX = /\.git$/u;

/** @hime5 msch.self.github Address GitHub repository URLs start with. */
const GITHUB = "https://github.com/";

/** @hime5 msch.self.name Package name msch is published under. */
export const SELF_NAME = manifest.name;

/** @hime5 msch.self.homepage Page msch links to as its home. */
export const SELF_HOMEPAGE = manifest.homepage;

/** @hime5 msch.self.directory Directory of msch inside its repository. */
const SELF_DIRECTORY = manifest.repository.directory;

/** @hime5 msch.self.repository GitHub owner and name of the repository msch lives in. */
export const SELF_REPOSITORY = pipe(
  manifest.repository.url,
  Str.replace(GIT_PREFIX, ""),
  Str.replace(GIT_SUFFIX, ""),
  Str.replace(GITHUB, ""),
);

/** @hime5 msch.self.renovate-preset Renovate preset msch publishes, which every repository extends. */
export const RENOVATE_PRESET = `github>${SELF_REPOSITORY}//${SELF_DIRECTORY}/renovate`;

/** @hime5 msch.self.renovate-preset-settings Settings of msch's Renovate preset, which repositories must not override. @internal */
export const RENOVATE_PRESET_SETTINGS: Readonly<Record<string, unknown>> = renovatePreset;
