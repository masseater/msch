import { VITE_CONFIG_FILE } from "@r_masseater/glossary";
import { problemAtIndex } from "@r_masseater/msch-workspace/text-position";
import { viteConfigOf } from "@r_masseater/msch-workspace/vite-config";
import type { problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect, Option } from "effect";

import { settingProblems } from "./setting-problems.ts";

type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.root-config.rule */
const RULE: RuleName = "unreadable-config";

/** @hime5 msch.root-config.start */
const START = 0;

/** @internal */
export const checkRootConfig = Effect.fn(function* checkRootConfig(root: string) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, VITE_CONFIG_FILE);
  const source = yield* files.readFile(file);
  if (Option.isNone(source)) {
    return [];
  }
  return yield* viteConfigOf(file).pipe(
    Effect.flatMap((config) => settingProblems({ root, file, source: source.value, config })),
    Effect.catchTag("ViteConfigUnreadable", ({ reason }) =>
      Effect.succeed([
        problemAtIndex(RULE)(file, "")(START, `msch could not load this file: ${reason}`),
      ]),
    ),
  );
});
