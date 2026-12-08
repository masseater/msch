import { Array as Arr, Option, pipe } from "effect";

import type { Listed } from "#/shared/lib/scanned-files.ts";

import { checkBannedTool, patternsBy, spawnPattern } from "./banned-tool.ts";
import type { BannedTool } from "./banned-tool.ts";

/**
 * Docker file names mapped to the podman names that replace them.
 * @hime5 msch.ban-tools.docker.renames
 */
const RENAMES: readonly (readonly [pattern: RegExp, name: string])[] = [
  [/(?:^|\/)Dockerfile(?:\.[^/]+)?$|\.dockerfile$/iu, "Containerfile"],
  [/(?:^|\/)(?:[^/]+)?\.dockerignore$/u, ".containerignore"],
  [/(?:^|\/)docker-compose(?:\.[^/]+)?\.ya?ml$/u, "compose.yaml"],
];

/**
 * Matches code that spawns docker or docker-compose as a process.
 * @hime5 msch.ban-tools.docker.spawn-patterns
 */
const SPAWN_PATTERNS: readonly RegExp[] = [spawnPattern("docker(?:-compose)?")];

/**
 * Matches docker and docker-compose commands in scripts, docs and workflows, and workflow steps
 * that use docker actions.
 * @hime5 msch.ban-tools.docker.command-patterns
 */
const COMMAND_PATTERNS: readonly RegExp[] = [
  /(?<![\w./@-])docker[ \t]+(?:build|buildx|compose|run|push|pull|login|logout|exec|tag|image|images|ps|rm|rmi|stop|start|kill|save|load|create|cp|inspect|logs|network|volume|system|manifest|context|container)\b/gu,
  /(?<![\w./@-])docker-compose[ \t]+(?:up|down|build|run|exec|pull|push|ps|logs|stop|start|restart|config)\b/gu,
  ...SPAWN_PATTERNS,
  /\buses:\s*["']?docker(?:\/[\w.-]+|:\/\/)/gu,
];

/** Gives the podman name for a Docker file, or nothing for other files. */
const renameOf = ({ name }: Listed): Option.Option<string> =>
  pipe(
    RENAMES,
    Arr.findFirst(([pattern]) => pattern.test(name)),
    Option.map(([, renamed]) => renamed),
  );

/**
 * Ban on Docker in favor of podman, with the files and commands it reports and the replacement each
 * message names.
 * @hime5 msch.ban-tools.docker.banned-tool
 */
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

/**
 * Reports Docker files and commands in the repository, since podman builds and runs its containers.
 * @internal
 */
export const checkDocker = (root: string): ReturnType<typeof checkBannedTool> =>
  checkBannedTool(root, DOCKER);
