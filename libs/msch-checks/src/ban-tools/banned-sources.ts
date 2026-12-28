import {
  isContainerfileName,
  isJsonExtension,
  isToolVersions,
} from "@r_masseater/msch-workspace/scanned-files";
import { Effect } from "effect";
import { extname } from "pathe";

import { isConfigSource } from "#/check-placement/index.ts";

import { containerfileMatches } from "./banned-containerfile.ts";
import { shellLaunchMatches, toolVersionsMatches } from "./banned-matchers.ts";
import type { BannedMatcher, CommandMatch } from "./banned-matchers.ts";
import { isNativeFile, nativeMatchesIn } from "./banned-native.ts";
import { isJsFile, jsMatchesIn, jsonMatchesIn } from "./banned-scripts.ts";
import { tomlMatches } from "./banned-toml.ts";
import { isYamlFile, yamlMatches } from "./banned-yaml.ts";

export type { BannedMatcher } from "./banned-matchers.ts";

/** @hime5 msch.banned-sources.start */
const START = 0;

const syncMatchesIn = (
  entry: { readonly name: string; readonly file: string },
  source: string,
  matcher: BannedMatcher,
): readonly CommandMatch[] => {
  if (isYamlFile(entry.name)) {
    return yamlMatches(source, matcher);
  }
  const extension = extname(entry.name);
  if (extension === ".toml") {
    return tomlMatches(entry, source, matcher);
  }
  if (isToolVersions(entry)) {
    return toolVersionsMatches(source, matcher);
  }
  if (isContainerfileName(entry.name)) {
    return containerfileMatches(source, matcher);
  }
  return shellLaunchMatches(source, START, matcher);
};

export const bannedCommandsIn = (
  entry: { readonly name: string; readonly file: string },
  source: string,
  matcher: BannedMatcher,
): Effect.Effect<readonly CommandMatch[]> => {
  if (isJsFile(entry.name)) {
    return jsMatchesIn({ name: entry.name, isConfig: isConfigSource(entry.name) }, source, matcher);
  }
  if (isJsonExtension(extname(entry.name))) {
    return jsonMatchesIn(entry.name, source, matcher);
  }
  if (isNativeFile(entry.name)) {
    return nativeMatchesIn(entry.name, source, matcher);
  }
  return Effect.succeed(syncMatchesIn(entry, source, matcher));
};
