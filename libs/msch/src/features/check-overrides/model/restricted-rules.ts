import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, String as Str, pipe } from "effect";

import { isScannedText, listedFiles, scanText } from "#/shared/lib/scanned-files.ts";
import type { Listed } from "#/shared/lib/scanned-files.ts";
import { positionOf } from "#/shared/lib/text-position.ts";

/** @hime5 msch.restricted-rules.rule Name reported for generic restriction rules. */
const RULE: RuleName = "unnamed-restriction";

/** @hime5 msch.restricted-rules.whole-match Index of the full rule name in a match and fallback offset. */
const WHOLE_MATCH = 0;

/** @hime5 msch.restricted-rules.restricted-prefix Prefix shared by the generic no-restricted lint rules. */
const RESTRICTED = "no-restricted-";

/** @hime5 msch.restricted-rules.unnamed Matches any no-restricted rule name, with or without a plugin prefix. */
const UNNAMED = new RegExp(`(?:[\\w@-]+/)?${RESTRICTED}[a-z]+(?:-[a-z]+)*\\b`, "gu");

const problemsIn = (entry: Listed, source: string): readonly Problem[] =>
  pipe(
    Arr.fromIterable(Str.matchAll(UNNAMED)(source)),
    Arr.map((found): Problem => ({
      file: entry.file,
      ...positionOf(source)(found.index ?? WHOLE_MATCH),
      rule: RULE,
      message: `${found[WHOLE_MATCH]} is not used in this repository, because its name does not say what an entry protects. Ban a package in dependencyRules.banned, and write any other restriction as a rule in msch-lint whose name states the intent.`,
    })),
  );

/** @internal */
export const checkRestrictedRules = Effect.fn("checkRestrictedRules")(
  function* checkRestrictedRules(root: string) {
    const listed = yield* listedFiles(root);
    return yield* scanText(pipe(listed, Arr.filter(isScannedText)), problemsIn);
  },
);
