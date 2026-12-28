import { YAML_EXTENSIONS } from "@r_masseater/msch-vocabulary";
import type { scanText } from "@r_masseater/msch-workspace/scanned-files";
import { baseName } from "@r_masseater/quinvaro";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import { checkBannedTool, patternsBy, spawnPattern } from "./banned-tool.ts";
import type { BannedTool } from "./banned-tool.ts";

type Listed = Parameters<typeof scanText>[0][number];

/** @hime5 msch.ban-tools.docker.spawn-patterns */
const SPAWN_PATTERNS: readonly RegExp[] = [spawnPattern("docker(?:-compose)?")];

/** @hime5 msch.ban-tools.docker.command-patterns */
const COMMAND_PATTERNS: readonly RegExp[] = [
  /(?<![\w./@-])docker[ \t]+(?:build|buildx|compose|run|push|pull|login|logout|exec|tag|image|images|ps|rm|rmi|stop|start|kill|save|load|create|cp|inspect|logs|network|volume|system|manifest|context|container)\b/gu,
  /(?<![\w./@-])docker-compose[ \t]+(?:up|down|build|run|exec|pull|push|ps|logs|stop|start|restart|config)\b/gu,
  ...SPAWN_PATTERNS,
  /\buses:\s*["']?docker(?:\/[\w.-]+|:\/\/)/gu,
];

const isDockerfile = (lower: string): boolean =>
  lower === "dockerfile" ||
  Str.startsWith("dockerfile.")(lower) ||
  Str.endsWith(".dockerfile")(lower);

const isComposeFile = (base: string): boolean =>
  pipe(
    YAML_EXTENSIONS,
    Arr.some(
      (extension) =>
        base === `docker-compose${extension}` ||
        (Str.startsWith("docker-compose.")(base) && Str.endsWith(extension)(base)),
    ),
  );

const renameOf = ({ name }: Listed): Option.Option<string> => {
  const base = baseName(name);
  if (isDockerfile(Str.toLowerCase(base))) {
    return Option.some("Containerfile");
  }
  if (Str.endsWith(".dockerignore")(base)) {
    return Option.some(".containerignore");
  }
  if (isComposeFile(base)) {
    return Option.some("compose.yaml");
  }
  return Option.none();
};

/** @hime5 msch.ban-tools.docker.banned-tool */
const DOCKER: BannedTool = {
  fileRule: "docker-file",
  commandRule: "docker-command",
  isFile: (entry) => Option.isSome(renameOf(entry)),
  patternsFor: patternsBy({ spawn: SPAWN_PATTERNS, command: COMMAND_PATTERNS }),
  fileMessage: (entry) =>
    `Docker is not used in this repository: podman builds and runs containers. Name this file ${Option.getOrElse(renameOf(entry), () => "for podman")}, the name podman reads.`,
  commandMessage: (command) =>
    `Docker is not used in this repository. Replace \`${command}\` with podman, which takes the same arguments.`,
};

/** @internal */
export const checkDocker = (root: string): ReturnType<typeof checkBannedTool> =>
  checkBannedTool(root, DOCKER);
