import { cachedScanText } from "@r_masseater/msch-workspace/file-results";
import type { scanText } from "@r_masseater/msch-workspace/scanned-files";
import { listedFiles } from "@r_masseater/msch-workspace/scanned-files";
import { problemAtIndex } from "@r_masseater/msch-workspace/text-position";
import { keyValues } from "@r_masseater/msch-workspace/workspace";
import { problemsCodec } from "@r_masseater/repo-kit/problem";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { scriptOf, stringsOfScript } from "#/literal-strings/index.ts";

type Listed = Parameters<typeof scanText>[0][number];

type LocatedText = ReturnType<typeof stringsOfScript>[number];

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.type-exemptions.rule */
const RULE: RuleName = "named-type-exemption";

/** @hime5 msch.type-exemptions.origins */
const ORIGINS: readonly string[] = ["file", "lib", "package"];

/** @hime5 msch.type-exemptions.message */
const MESSAGE =
  "exempts a type from a lint rule by its name. Such a list is written by hand for every dependency and only grows. msch-lint/readonly-parameters reads where each type is declared and exempts the types of packages and of the language by itself, so remove the entry. For another rule, add a rule to msch-lint that reads the declaration.";

/** @hime5 msch.type-exemptions.origin-key */
const ORIGIN_KEY = "from";

const exempted = ({ text }: LocatedText): boolean => Arr.contains(ORIGINS, text);

const problemsIn = (entry: Listed, source: string): Effect.Effect<readonly Problem[]> =>
  scriptOf(entry.name, source).pipe(
    Effect.map((script) =>
      pipe(
        script,
        Option.toArray,
        Arr.flatMap((found) =>
          pipe(
            keyValues(ORIGIN_KEY)(found.program),
            Arr.flatMap((value) => stringsOfScript({ program: value, offset: found.offset })),
          ),
        ),
        Arr.filter(exempted),
        Arr.map(({ index }) => problemAtIndex(RULE)(entry.file, source)(index, MESSAGE)),
      ),
    ),
  );

/** @internal */
export const checkTypeExemptions = Effect.fn(function* checkTypeExemptions(root: string) {
  const listed = yield* listedFiles(root);
  return yield* cachedScanText({
    root,
    name: "type-exemptions",
    salt: [],
    codec: problemsCodec(),
  })(listed, problemsIn);
});
