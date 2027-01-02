import { DECISION_MODEL, DECISION_TIMEOUT_MS, SELF_NAME } from "@r_masseater/msch-vocabulary";
import { definePreset } from "@r_masseater/vpa-presets";
import { Effect, Record as Rec, pipe } from "effect";

import { jsPlugin } from "#/repository-config/presets/lint-plugins.ts";
import { TESTS, TYPESCRIPT } from "#/repository-config/presets/source-files.ts";

/** @hime5 msch.presets.decision-rules */
export const decisionRules = definePreset({
  reason: "形で書けない決まりは、モデルへの問いとして lint に載せる",
  parts: {
    lint: () =>
      pipe(
        Effect.promise(() => import("@r_masseater/msch-oxlint/decision-rules")),
        Effect.map(
          ({
            default: {
              meta: { name: plugin },
              rules,
            },
          }) => ({
            jsPlugins: [jsPlugin("stack")],
            settings: { [plugin]: { model: DECISION_MODEL, timeoutMs: DECISION_TIMEOUT_MS } },
            overrides: [
              {
                files: TYPESCRIPT,
                excludeFiles: TESTS,
                rules: pipe(
                  rules,
                  Rec.mapEntries((_rule, name) => [`${plugin}/${name}`, "error"] as const),
                ),
              },
            ],
          }),
        ),
        Effect.runPromise,
      ),
    fallow: {
      framework: [
        {
          name: "oxlint-plugin-decision",
          enablers: [SELF_NAME],
          entryPoints: ["decision-rules.ts"],
        },
      ],
    },
  },
  except: {
    "named-exports": {
      lint: {
        overrides: [
          { files: ["**/decision-rules.ts"], rules: { "import/no-default-export": "off" } },
        ],
      },
    },
  },
});
