import { String as Str, pipe } from "effect";

import manifest from "#package.json" with { type: "json" };
import renovatePreset from "#renovate.json" with { type: "json" };

/** @hime5 msch.self.git-prefix */
const GIT_PREFIX = "git+";

/** @hime5 msch.self.git-suffix */
const GIT_SUFFIX = ".git";

/** @hime5 msch.self.github */
const GITHUB = "https://github.com/";

/** @hime5 msch.self.name */
export const SELF_NAME = manifest.name;

/** @hime5 msch.self.homepage */
export const SELF_HOMEPAGE = manifest.homepage;

/** @hime5 msch.self.directory */
const SELF_DIRECTORY = manifest.repository.directory;

/** @hime5 msch.self.start */
const START = 0;

const withoutPrefix =
  (prefix: string) =>
  (text: string): string => {
    if (Str.startsWith(prefix)(text)) {
      return Str.slice(prefix.length)(text);
    }
    return text;
  };

const withoutSuffix =
  (suffix: string) =>
  (text: string): string => {
    if (Str.endsWith(suffix)(text)) {
      return Str.slice(START, text.length - suffix.length)(text);
    }
    return text;
  };

/** @hime5 msch.self.repository */
export const SELF_REPOSITORY = pipe(
  manifest.repository.url,
  withoutPrefix(GIT_PREFIX),
  withoutSuffix(GIT_SUFFIX),
  withoutPrefix(GITHUB),
);

/** @hime5 msch.self.renovate-preset */
export const RENOVATE_PRESET = `github>${SELF_REPOSITORY}//${SELF_DIRECTORY}/renovate`;

/**
 * @hime5 msch.self.renovate-preset-settings
 * @internal
 */
export const RENOVATE_PRESET_SETTINGS: Readonly<Record<string, unknown>> = renovatePreset;
