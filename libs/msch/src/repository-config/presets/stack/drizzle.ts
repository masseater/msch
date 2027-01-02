import { definePreset } from "@r_masseater/vpa-presets";
import { Effect, Record as Rec, pipe } from "effect";
import type { UserConfig } from "vite-plus";

import { jsPlugin } from "#/repository-config/presets/lint-plugins.ts";

type LintPart = NonNullable<UserConfig["lint"]>;

/** @hime5 msch.presets.drizzle.database */
const DATABASE = { drizzleObjectName: ["db"] };

/** @hime5 msch.presets.drizzle */
export const drizzle = definePreset({
  reason: "データベースは Drizzle だけで扱い、SQL を手で書かない",
  parts: {
    lint: () =>
      pipe(
        Effect.promise(() => import("@r_masseater/oxlint-typed-rules-drizzle")),
        Effect.map(({ default: { rules } }): LintPart => ({
          jsPlugins: [jsPlugin("drizzle"), jsPlugin("msch-lint")],
          rules: {
            ...pipe(
              rules,
              Rec.mapEntries((_rule, name) => [`drizzle/${name}`, "error"] as const),
            ),
            "drizzle/enforce-delete-with-where": ["error", DATABASE],
            "drizzle/enforce-update-with-where": ["error", DATABASE],
            "msch-lint/no-hand-written-sql": "error",
          },
        })),
        Effect.runPromise,
      ),
    fallow: {
      framework: [
        {
          name: "drizzle-configs",
          enablers: ["drizzle-kit"],
          entryPoints: ["drizzle.*.config.ts"],
        },
      ],
    },
  },
});
