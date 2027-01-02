import { definePreset } from "@r_masseater/vpa-presets";

/** @hime5 msch.presets.podman */
export const podman = definePreset({
  reason:
    "コンテナは podman で動かし、ファイルには Containerfile、.containerignore、compose.yaml の名前を付ける",
  parts: {
    bannedFiles: {
      files: [
        "**/{Dockerfile,dockerfile,DOCKERFILE}",
        "**/{Dockerfile,dockerfile,DOCKERFILE}.*",
        "**/*.{Dockerfile,dockerfile,DOCKERFILE}",
        "**/{.dockerignore,*.dockerignore}",
        "**/docker-compose.{yml,yaml}",
        "**/docker-compose.*.{yml,yaml}",
      ],
    },
  },
});
