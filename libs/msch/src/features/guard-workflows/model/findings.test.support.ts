import { lint } from "@r_masseater/fu4";
import { Array as Arr, Effect, Record as Rec, String as Str, pipe } from "effect";

import { gitRepositoryWith } from "#/shared/lib/repository.test.support.ts";

import { workflowPolicy } from "./policy.ts";

const RULE_PREFIX = "msch/";

export const findingsFor = Effect.fn("findingsFor")(function* findingsFor(
  files: Readonly<Record<string, string>>,
  rules: readonly string[],
) {
  const root = yield* gitRepositoryWith(files);
  const found = yield* lint({
    root,
    files: pipe(
      Rec.keys(files),
      Arr.filter((file) => Str.startsWith(".github/")(file)),
    ),
    config: workflowPolicy(),
  });
  return pipe(
    found,
    Arr.map(({ path, line, rule }) => ({
      rule: Str.replace(RULE_PREFIX, "")(rule),
      text: `${path}:${String(line)}`,
    })),
    Arr.filter(({ rule }) => Arr.contains(rules, rule)),
    Arr.map(({ rule, text }) => `${text} ${rule}`),
  );
});
