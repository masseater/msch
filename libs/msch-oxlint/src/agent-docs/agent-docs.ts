import { agentMdRules } from "@r_masseater/agent-md-rules/y8";
import { CHANGELOG_FILE, exempt } from "@r_masseater/msch-vocabulary";
import type { y8 } from "@r_masseater/y8";
import { recommended } from "@r_masseater/y8-rules";
import { Array as Arr, Option, Record as Rec, String as Str, pipe } from "effect";

import { coreConcepts } from "./core-concepts.ts";

type Y8Settings = ReturnType<typeof y8>["settings"]["Type"];

type IndexSkill = NonNullable<Parameters<typeof agentMdRules>[0]>;

const indexSkillOf = (indexSkill: Option.Option<string>): IndexSkill =>
  Option.match(indexSkill, {
    onNone: (): IndexSkill => ({}),
    onSome: (index): IndexSkill => ({ index }),
  });

type Override = NonNullable<Y8Settings["overrides"]>[number];

type Rules = NonNullable<Override["rules"]>;

/** @hime5 msch.agent-docs.anywhere */
const ANYWHERE = "**/";

/** @hime5 msch.agent-docs.below-root */
const BELOW_ROOT = "*/**/";

const isRootOnly = ({ files }: Override): boolean =>
  pipe(
    files,
    Arr.every((file) => !Str.includes("/")(file)),
  );

const prefixedWith = (prefix: string, { files }: Override): string[] =>
  pipe(
    files,
    Arr.map((file) => `${prefix}${file}`),
  );

const valuesBelow = (settings: Y8Settings, root: Override): Rules => {
  const anywhere = prefixedWith(ANYWHERE, root);
  const covering = pipe(
    settings.overrides ?? [],
    Arr.filter(({ files }) => Arr.isReadonlyArrayEmpty(Arr.difference(anywhere, files))),
    Arr.map(({ rules }) => rules),
    Arr.prepend(settings.rules ?? {}),
    Arr.flatMap((rules) => Rec.toEntries(rules)),
    Arr.filter(([rule]) => Rec.has(root.rules, rule)),
  );
  return Rec.fromEntries(covering);
};

const composable = (settings: Y8Settings): Y8Settings => ({
  ...settings,
  extends: pipe(settings.extends ?? [], Arr.map(composable)),
  overrides: pipe(
    settings.overrides ?? [],
    Arr.flatMap((override) => {
      if (isRootOnly(override)) {
        return [
          { ...override, files: prefixedWith(ANYWHERE, override) },
          { files: prefixedWith(BELOW_ROOT, override), rules: valuesBelow(settings, override) },
        ];
      }
      return [override];
    }),
  ),
});

/** @hime5 msch.agent-docs.ignores */
export const MARKDOWN_IGNORES = [".agents/skills/**", CHANGELOG_FILE, "**/CLAUDE.md", ...exempt];

/** @hime5 msch.agent-docs.eval-files */
export const EVAL_FILES = ["**/evals/*/prompt.md", "**/evals/*/graders/*.md"];

export const markdownOf = (indexSkill: Option.Option<string>): Y8Settings => ({
  extends: [
    recommended(),
    coreConcepts(),
    pipe(indexSkill, indexSkillOf, agentMdRules, composable),
  ],
  ignores: MARKDOWN_IGNORES,
  rules: { "markdownlint/MD060": "off" },
  overrides: [{ files: EVAL_FILES, rules: { "markdownlint/MD041": "off" } }],
});
