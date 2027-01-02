import { definePreset } from "@r_masseater/vpa-presets";

/** @hime5 msch.presets.action-scripts.files */
const FILES = [".github/**/*.ts"];

/** @hime5 msch.presets.action-scripts */
export const actionScripts = definePreset({
  reason: "共有アクションのスクリプトは、依存を入れる前に Node.js だけで動かす",
  parts: {
    lint: {
      plugins: ["eslint", "import", "node", "oxc", "unicorn"],
      overrides: [
        {
          files: FILES,
          rules: {
            "eslint/no-console": "off",
            "eslint/no-undefined": "off",
            "import/no-relative-parent-imports": "off",
            "node/no-process-env": "off",
            "node/no-sync": "off",
            "oxc/no-async-await": "off",
            "unicorn/no-process-exit": "off",
          },
        },
      ],
    },
    fallow: {
      framework: [
        {
          name: "shared-actions",
          detection: { type: "fileExists", pattern: ".github/shared-actions/*/action.yml" },
          entryPointRole: "runtime",
          entryPoints: [".github/shared-actions/*/*.ts"],
        },
      ],
    },
  },
  except: {
    effect: {
      lint: {
        overrides: [
          {
            files: FILES,
            rules: {
              "msch-lint/plain-function-is-pure": "off",
              "effecttsgo/async-function": "off",
              "effecttsgo/global-console": "off",
              "effecttsgo/global-fetch": "off",
              "effecttsgo/global-json": "off",
              "effecttsgo/node-builtin-import": "off",
              "effecttsgo/prefer-effect-array": "off",
              "effecttsgo/prefer-effect-record": "off",
              "effecttsgo/prefer-effect-string": "off",
              "effecttsgo/process-env": "off",
            },
          },
        ],
      },
    },
    "baseline-web": {
      lint: { overrides: [{ files: FILES, rules: { "baseline-js/use-baseline": "off" } }] },
    },
  },
});
