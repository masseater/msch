import { definePreset } from "@r_masseater/vpa-presets";
import { Effect, Record as Rec, pipe } from "effect";
import type { UserConfig } from "vite-plus";

import { jsPlugin } from "#/repository-config/presets/lint-plugins.ts";
import { VITE_CONFIGS } from "#/repository-config/presets/source-files.ts";

type LintPart = NonNullable<UserConfig["lint"]>;

/** @hime5 msch.presets.baseline-web */
export const baselineWeb = definePreset({
  reason: "Web の機能は、広く使えるようになった物だけを、読み上げと操作に合う形で使う",
  parts: {
    lint: () =>
      pipe(
        Effect.promise(() => import("eslint-plugin-baseline-js")),
        Effect.map(({ default: { rules, configs } }): LintPart => ({
          plugins: ["jsx-a11y"],
          jsPlugins: [jsPlugin("baseline-js")],
          rules: {
            ...pipe(
              rules,
              Rec.mapEntries((_rule, name) => [`baseline-js/${name}`, "error"] as const),
            ),
            ...configs.recommended().rules,
            "baseline-js/use-baseline": [
              "error",
              {
                available: "widely",
                ignoreFeatures: ["top-level-await", "regexp-escape"],
                includeWebApis: { preset: "auto" },
                includeJsBuiltins: { preset: "auto" },
              },
            ],
            "jsx-a11y/no-redundant-roles": ["error", { ul: ["list"], ol: ["list"] }],
            "jsx-a11y/no-noninteractive-tabindex": [
              "error",
              { tags: ["section"], roles: ["tabpanel"] },
            ],
          },
          overrides: [{ files: VITE_CONFIGS, rules: { "baseline-js/use-baseline": "off" } }],
        })),
        Effect.runPromise,
      ),
  },
});
