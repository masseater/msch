import { viteConfigOf } from "@r_masseater/msch-workspace/vite-config";
import type { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect } from "effect";

import { forgetBuilt, lastAdditions, lastBuilt } from "./built-config.ts";
import type { Expectations, FinalConfig } from "./config-sections.ts";
import { GIT_HOOKS } from "./git-hooks.ts";

type ViteConfigUnreadable = Effect.Error<ReturnType<typeof viteConfigOf>>;

/** @internal */
export const resolvedConfig = (
  file: string,
): Effect.Effect<FinalConfig, ViteConfigUnreadable, RepositoryFiles> =>
  Effect.sync(forgetBuilt).pipe(Effect.andThen(viteConfigOf(file)));

/** @internal */
export const expectations = (): Expectations => ({
  ...lastAdditions(),
  gitHooks: GIT_HOOKS,
  built: lastBuilt(),
});
