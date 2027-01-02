import { cachedScanText } from "@r_masseater/msch-workspace/file-results";
import type { scanText } from "@r_masseater/msch-workspace/scanned-files";
import { listedFiles } from "@r_masseater/msch-workspace/scanned-files";
import { positionOf } from "@r_masseater/msch-workspace/text-position";
import { problemsCodec } from "@r_masseater/repo-kit/problem";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { hasStrings, stringsOf } from "#/literal-strings/index.ts";
import type { stringsOfScript } from "#/literal-strings/index.ts";

type Listed = Parameters<typeof scanText>[0][number];

type LocatedText = ReturnType<typeof stringsOfScript>[number];

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.restricted-rules.rule */
const RULE: RuleName = "unnamed-restriction";

/** @hime5 msch.restricted-rules.restricted-prefix */
const RESTRICTED = "no-restricted-";

/** @hime5 msch.restricted-rules.plugin-separator */
const PLUGIN_SEPARATOR = "/";

/** @hime5 msch.restricted-rules.option-separator */
const OPTION_SEPARATOR = "=";

const isUnnamed = ({ text }: LocatedText): boolean =>
  pipe(
    Str.split(OPTION_SEPARATOR)(text),
    Arr.last,
    Option.map(Str.split(PLUGIN_SEPARATOR)),
    Option.flatMap(Arr.last),
    Option.exists((name) => Str.startsWith(RESTRICTED)(name) && name.length > RESTRICTED.length),
  );

const problemOf =
  (entry: Listed, source: string) =>
  ({ index, text }: LocatedText): Problem => ({
    file: entry.file,
    ...positionOf(source)(index),
    rule: RULE,
    message: `${text} is not used in this repository, because its name does not say what an entry protects. Ban a package with the rule dependencies/banned of treelint, and write any other restriction as a rule in msch-lint whose name states the intent.`,
  });

const problemsIn = (entry: Listed, source: string): Effect.Effect<readonly Problem[]> =>
  stringsOf(entry.name, source).pipe(
    Effect.map((found) => pipe(found, Arr.filter(isUnnamed), Arr.map(problemOf(entry, source)))),
  );

/** @internal */
export const checkRestrictedRules = Effect.fn(function* checkRestrictedRules(root: string) {
  const listed = yield* listedFiles(root);
  const readable = pipe(
    listed,
    Arr.filter(({ name }) => hasStrings(name)),
  );
  return yield* cachedScanText({
    root,
    name: "restricted-rules",
    salt: [],
    codec: problemsCodec(),
  })(readable, problemsIn);
});
