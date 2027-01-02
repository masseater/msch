import { definePreset } from "@r_masseater/vpa-presets";
import { Effect, pipe } from "effect";

/** @hime5 msch.presets.conventional-commits */
export const conventionalCommits = definePreset({
  reason: "版はコミットの種類から決めるので、Conventional Commits で書く",
  parts: {
    commitlint: () =>
      pipe(
        Effect.promise(() => import("@r_masseater/msch-checks/repository-commit")),
        Effect.map(({ commitLintConfig }) => commitLintConfig()),
        Effect.runPromise,
      ),
    gitHooks: { "commit-msg": ['vp exec msch --commit-msg "$1"'] },
  },
});
