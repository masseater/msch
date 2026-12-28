import { YAML_EXTENSIONS } from "@r_masseater/msch-vocabulary";
import { firstPositionalArg } from "@r_masseater/msch-workspace/command-operands";
import { baseName } from "@r_masseater/quinvaro";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import { checkBannedTool, shownLaunch } from "./banned-tool.ts";
import type { BannedTool, Launch } from "./banned-tool.ts";

/** @hime5 msch.ban-tools.docker.programs */
const DOCKER_PROGRAMS = new Set(["docker", "docker-compose"]);

/** @hime5 msch.ban-tools.docker.value-flags */
const DOCKER_VALUE_FLAGS = new Set([
  "-H",
  "--host",
  "-c",
  "--context",
  "--config",
  "-l",
  "--log-level",
  "-f",
  "--file",
  "-p",
  "--project-name",
  "--profile",
  "--project-directory",
  "--env-file",
]);

/** @hime5 msch.ban-tools.docker.subcommands */
const DOCKER_SUBCOMMANDS = new Set([
  "build",
  "buildx",
  "compose",
  "run",
  "push",
  "pull",
  "login",
  "logout",
  "exec",
  "tag",
  "image",
  "images",
  "ps",
  "rm",
  "rmi",
  "stop",
  "start",
  "kill",
  "save",
  "load",
  "create",
  "cp",
  "inspect",
  "logs",
  "network",
  "volume",
  "system",
  "manifest",
  "context",
  "container",
]);

/** @hime5 msch.ban-tools.docker.compose-subcommands */
const COMPOSE_SUBCOMMANDS = new Set([
  "up",
  "down",
  "build",
  "run",
  "exec",
  "pull",
  "push",
  "ps",
  "logs",
  "stop",
  "start",
  "restart",
  "config",
]);

const isBannedProgram = (program: string): boolean => DOCKER_PROGRAMS.has(baseName(program));

const bannedLaunch = (launch: Launch): Option.Option<string> => {
  const program = baseName(launch.program);
  const sub = firstPositionalArg(launch.args, DOCKER_VALUE_FLAGS);
  if (program === "docker" && Option.exists(sub, (arg) => DOCKER_SUBCOMMANDS.has(arg))) {
    return Option.some(shownLaunch(launch));
  }
  if (program === "docker-compose" && Option.exists(sub, (arg) => COMPOSE_SUBCOMMANDS.has(arg))) {
    return Option.some(shownLaunch(launch));
  }
  return Option.none();
};

const isBannedAction = (uses: string): boolean =>
  Str.startsWith("docker/")(uses) || Str.startsWith("docker://")(uses);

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

const renameOf = ({ name }: { readonly name: string }): Option.Option<string> => {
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
  isBannedProgram,
  bannedLaunch,
  isBannedAction,
  isBannedToolName: (tool) => DOCKER_PROGRAMS.has(tool),
  fileMessage: (entry) =>
    `Docker is not used in this repository: podman builds and runs containers. Name this file ${Option.getOrElse(renameOf(entry), () => "for podman")}, the name podman reads.`,
  commandMessage: (command) =>
    `Docker is not used in this repository. Replace \`${command}\` with podman, which takes the same arguments.`,
};

/** @internal */
export const checkDocker = (root: string): ReturnType<typeof checkBannedTool> =>
  checkBannedTool(root, DOCKER);
