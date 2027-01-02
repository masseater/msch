import { definePreset } from "@r_masseater/vpa-presets";

/** @hime5 msch.presets.checked-documents */
export const checkedDocuments = definePreset({
  reason: "Markdown は y8 だけで検査し、決め方は vite.config.ts だけに書く",
  parts: {
    bannedFiles: {
      files: [
        "**/{.markdownlint,.markdownlint-cli2,.markdownlintignore}",
        "**/{.markdownlint,.markdownlint-cli2}.*",
      ],
    },
  },
});
