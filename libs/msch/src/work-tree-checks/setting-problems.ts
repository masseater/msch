import { Effect } from "effect";

import type { FinalConfig } from "#/config-weakenings/index.ts";

import { emptyWaits } from "./empty-wait.ts";
import { idleVerifyEntries } from "./idle-verify.ts";
import { needlessExceptions } from "./impure-exceptions.ts";
import { unusedProperNouns } from "./unused-proper-nouns.ts";
import type { ConfigFile } from "./unused-proper-nouns.ts";

/** @internal */
export const settingProblems = Effect.fn(function* settingProblems(
  given: ConfigFile & { readonly config: Pick<FinalConfig, "run"> },
) {
  return [
    ...(yield* unusedProperNouns(given)),
    ...(yield* idleVerifyEntries(given.root, given.config)),
    ...(yield* emptyWaits(given.root)),
    ...(yield* needlessExceptions(given.root)),
  ];
});
