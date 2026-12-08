import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, String as Str, pipe } from "effect";

import { isScannedText, listedFiles, scanText } from "#/shared/lib/scanned-files.ts";
import type { Listed } from "#/shared/lib/scanned-files.ts";
import { positionOf } from "#/shared/lib/text-position.ts";

/**
 * Name under which findings about hand-written lint exemptions for named types are reported.
 * @hime5 msch.type-exemptions.rule
 */
const RULE: RuleName = "named-type-exemption";

/**
 * Fallback offset used when a regular expression match carries no index, pointing at the start of
 * the source.
 * @hime5 msch.type-exemptions.whole-match
 */
const WHOLE_MATCH = 0;

/**
 * Alternatives a type exemption entry may name as where a type comes from, joined for use inside a
 * pattern.
 * @hime5 msch.type-exemptions.origins
 */
const ORIGINS = "file|lib|package";

/**
 * Pattern that finds an entry naming where an exempted type is declared, the mark of a type
 * exempted from a lint rule by its name.
 * @hime5 msch.type-exemptions.specifier
 */
const SPECIFIER = new RegExp(`["']?\\bfrom["']?\\s*:\\s*["'](?:${ORIGINS})["']`, "gu");

/**
 * Reports each place in a scanned file that exempts a type from a lint rule by its name, pointing
 * to msch-lint rules that read declarations instead.
 */
const problemsIn = (entry: Listed, source: string): readonly Problem[] =>
  pipe(
    Arr.fromIterable(Str.matchAll(SPECIFIER)(source)),
    Arr.map((found): Problem => ({
      file: entry.file,
      ...positionOf(source)(found.index ?? WHOLE_MATCH),
      rule: RULE,
      message:
        "exempts a type from a lint rule by its name. Such a list is written by hand for every dependency and only grows. msch-lint/readonly-parameters reads where each type is declared and exempts the types of packages and of the language by itself, so remove the entry. For another rule, add a rule to msch-lint that reads the declaration.",
    })),
  );

/**
 * Scans every listed text file of a repository for lists that exempt types from lint rules by name,
 * which only grow and should be replaced by declaration-aware rules.
 * @internal
 */
export const checkTypeExemptions = Effect.fn("checkTypeExemptions")(function* checkTypeExemptions(
  root: string,
) {
  const listed = yield* listedFiles(root);
  return yield* scanText(pipe(listed, Arr.filter(isScannedText)), problemsIn);
});
