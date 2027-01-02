import { PNPM_WORKSPACE_FILE } from "@r_masseater/glossary";
import { SELF_NAME } from "@r_masseater/msch-vocabulary";
import { definePreset } from "@r_masseater/vpa-presets";

/** @hime5 msch.presets.entry-points */
export const entryPoints = definePreset({
  reason: "名前だけで読み込まれるファイルは、読み込む道具の側に書いて使用中と数える",
  parts: {
    fallow: {
      usedClassMembers: [{ implements: "TestSequencer", members: ["shard", "sort"] }],
      framework: [
        { name: "better-auth-cli", enablers: ["auth"], entryPoints: ["auth.config.ts"] },
        {
          name: "remotion-entry",
          enablers: ["@remotion/cli"],
          entryPointRole: "runtime",
          entryPoints: ["src/index.{ts,tsx}"],
        },
        {
          name: "msch",
          enablers: [SELF_NAME],
          toolingDependencies: [
            "@commitlint/config-conventional",
            "@textlint-ja/textlint-rule-preset-ai-writing",
            "fallow",
            "textlint-rule-preset-ja-technical-writing",
          ],
        },
        {
          name: "agent-effect-plugins",
          enablers: ["@r_masseater/agent-effect-plugins"],
          entryPoints: ["plugin.ts"],
        },
        {
          name: "agent-effect-plugins-tests",
          enablers: ["@r_masseater/agent-effect-plugins"],
          entryPointRole: "test",
          entryPoints: ["**/*.test.ts"],
        },
        {
          name: "skills",
          enablers: ["skills"],
          configPatterns: ["skills-lock.json"],
          toolingDependencies: ["skills"],
        },
        {
          name: "tanstack-intent",
          enablers: ["@tanstack/intent"],
          configPatterns: [".intent/hooks/*.mjs"],
          toolingDependencies: ["@tanstack/intent"],
        },
        {
          name: "modern-web-guidance",
          enablers: ["modern-web-guidance"],
          alwaysUsed: [PNPM_WORKSPACE_FILE],
          toolingDependencies: ["modern-web-guidance"],
        },
      ],
    },
    bannedFiles: {
      files: [
        "**/fallow-plugin-*.{json,jsonc,toml}",
        "**/.fallow/plugins/*.{json,jsonc,toml}",
        "**/{knip,.knip}.{js,mjs,cjs,ts,mts,cts}",
      ],
    },
  },
});
