import { definePreset } from "@r_masseater/vpa-presets";
import { Array as Arr, Effect, Record as Rec, Struct, pipe } from "effect";
import type { UserConfig } from "vite-plus";

import { jsPlugin } from "#/repository-config/presets/lint-plugins.ts";
import { TESTS, TYPESCRIPT } from "#/repository-config/presets/source-files.ts";

type LintPart = NonNullable<UserConfig["lint"]>;

/** @hime5 msch.presets.effect.unused-rules */
const UNUSED_RULES = {
  "effecttsgo/catch-to-ignore": "off",
  "effecttsgo/catch-to-or-else-succeed": "off",
  "effecttsgo/effect-fn-opportunity": "off",
  "effecttsgo/missing-pipeable-signature": "off",
  "effecttsgo/experimental-api-usage": "off",
  "effecttsgo/unstable-api-usage": "off",
} as const;

/** @hime5 msch.presets.effect.own-rules */
const OWN_RULES = {
  "msch-lint/ecosystem-readers": "error",
  "msch-lint/effect-gen-in-fn": "error",
  "msch-lint/effect-fn-named-generator": "error",
  "msch-lint/effect-fn-unnamed": "error",
  "msch-lint/main-through-start": "error",
  "msch-lint/platform-node-by-module": "error",
  "msch-lint/selective-error-recovery": "error",
} as const;

/** @hime5 msch.presets.effect */
export const effect = definePreset({
  reason: "処理は Effect で書き、失敗と依存を型に出す",
  parts: {
    lint: () =>
      pipe(
        Effect.promise(() => import("@effect/tsgo/oxlint-presets")),
        Effect.map(({ presets }): LintPart => ({
          plugins: ["effecttsgo"],
          jsPlugins: [jsPlugin("msch-lint")],
          rules: {
            ...Rec.fromIterableWith(
              pipe(
                Rec.values(presets),
                Arr.flatMap(({ rules }) => Struct.keys(rules ?? {})),
              ),
              (name) => [name, "error"] as const,
            ),
            ...UNUSED_RULES,
            ...OWN_RULES,
          },
          overrides: [
            {
              files: TYPESCRIPT,
              excludeFiles: TESTS,
              rules: { "msch-lint/plain-function-is-pure": "error" },
            },
          ],
        })),
        Effect.runPromise,
      ),
    skills: () =>
      pipe(
        Effect.promise(() => import("@r_masseater/msch-checks/default-skills")),
        Effect.map(({ defaultSkills }) => defaultSkills()),
        Effect.runPromise,
      ),
  },
});
