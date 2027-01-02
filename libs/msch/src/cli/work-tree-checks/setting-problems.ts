import { Effect } from "effect";
import type { UserConfig } from "vite-plus";

import { emptyWaits } from "./empty-wait.ts";
import { idleVerifyEntries } from "./idle-verify.ts";
import { unusedProperNouns } from "./unused-proper-nouns.ts";
import type { ConfigFile } from "./unused-proper-nouns.ts";

/** @internal */
export const settingProblems = Effect.fn(function* settingProblems(
  given: ConfigFile & { readonly config: Pick<UserConfig, "run"> },
) {
  return [
    ...(yield* unusedProperNouns(given)),
    ...(yield* idleVerifyEntries(given.root, given.config)),
    ...(yield* emptyWaits(given.root)),
  ];
});
