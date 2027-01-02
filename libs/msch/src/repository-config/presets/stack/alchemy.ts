import { definePreset } from "@r_masseater/vpa-presets";

import { jsPlugin } from "#/repository-config/presets/lint-plugins.ts";

/** @hime5 msch.presets.alchemy */
export const alchemy = definePreset({
  reason: "インフラは Alchemy と Cloudflare だけで扱い、費用と記録の守りを付ける",
  parts: {
    lint: () => ({
      jsPlugins: [jsPlugin("msch-lint")],
      rules: {
        "msch-lint/worker-logpush": "error",
        "msch-lint/worker-cpu-limit": "error",
        "msch-lint/attributed-model-call": "error",
        "msch-lint/gated-model-call": "error",
        "msch-lint/gated-model-request": "error",
        "msch-lint/no-direct-openrouter": "error",
        "msch-lint/workers-ai-through-runner": "error",
        "msch-lint/ai-gateway-logs": "error",
        "msch-lint/ai-gateway-spend-limit": "error",
        "msch-lint/ai-gateway-cache": "error",
      },
      overrides: [
        {
          files: ["**/*.ts"],
          excludeFiles: ["**/*.test.ts"],
          rules: {
            "msch-lint/protected-storage": "error",
            "msch-lint/japan-storage": "error",
            "msch-lint/stack-named-by-app": "error",
            "msch-lint/stack-checks-app-prefix": "error",
          },
        },
      ],
    }),
    bannedFiles: {
      files: [
        "**/wrangler.{toml,json,jsonc}",
        "**/Pulumi.{yml,yaml}",
        "**/Pulumi.*.{yml,yaml}",
        "**/*.{tf,tfvars}",
      ],
    },
    fallow: {
      framework: [
        {
          name: "alchemy",
          enablers: ["alchemy"],
          entryPoints: ["alchemy.*.ts", "*.worker.ts"],
          toolingDependencies: ["alchemy"],
        },
      ],
    },
  },
  except: {
    "named-exports": {
      lint: {
        overrides: [{ files: ["**/alchemy.*.ts"], rules: { "import/no-default-export": "off" } }],
      },
    },
  },
});
