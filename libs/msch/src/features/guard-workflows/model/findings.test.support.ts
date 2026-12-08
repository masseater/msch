import { lint } from "@r_masseater/fu4";
import { gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Record as Rec, String as Str, pipe } from "effect";

import { workflowPolicy } from "./policy.ts";

/**
 * Plugin prefix stripped from rule names so cases compare bare rule names.
 * @hime5 msch.test.guard-workflows-findings.rule-prefix
 */
const RULE_PREFIX = "msch/";

/**
 * Lints workflow files of a fixture git repository with the workflow policy and returns the chosen
 * rules' findings as location lines.
 */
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
