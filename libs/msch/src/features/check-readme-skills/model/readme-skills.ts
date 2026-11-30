import { groupOf } from "@masseater.dev/lint-host/collections";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";

import { SKILLS_END, SKILLS_START, pluginsIn } from "#/entities/workspace/index.ts";
import type { Plugin, PluginSkill } from "#/entities/workspace/index.ts";
import { problemInFile } from "#/shared/lib/problem.ts";
import type { RuleName } from "#/shared/lib/problem.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";

const RULE: RuleName = "readme-skills";
const README_FILE = "README.md";
const FIRST_SENTENCE = /^[\s\S]*?(?:。|\.(?=\s|$))/u;
const CALLED_SKILL = /`(?<name>[a-z0-9-]+:[a-z0-9-]+)`/u;
const EMPTY = "";
const START = 0;
const HEADER = ["| 呼び出し | 使う場面 | 本体のスキル |", "| --- | --- | --- |"];

const SkillFields = Schema.Struct({
  description: Schema.optionalKey(Schema.String),
  "argument-hint": Schema.optionalKey(Schema.String),
  "disable-model-invocation": Schema.optionalKey(Schema.Boolean),
});
const decodeFields = Schema.decodeUnknownOption(SkillFields);

const problem = problemInFile(RULE);

const cell = (text: string): string =>
  pipe(text, Str.replaceAll("|", String.raw`\|`), Str.replaceAll("\n", " "));

const sceneOf = (description: string): string =>
  pipe(
    Option.fromNullishOr(FIRST_SENTENCE.exec(description)),
    Option.flatMap(Arr.head),
    Option.getOrElse(() => description),
  );

const targetOf = (fields: typeof SkillFields.Type, body: string): string =>
  pipe(
    Option.liftPredicate(body, () => fields["disable-model-invocation"] === true),
    Option.flatMap((text) => groupOf("name")(CALLED_SKILL.exec(text))),
    Option.map((name) => `\`${name}\``),
    Option.getOrElse(() => EMPTY),
  );

const rowOf = ({ plugin, name, frontmatter }: PluginSkill): Option.Option<string> =>
  pipe(
    decodeFields(frontmatter.fields),
    Option.map((fields) => {
      const hint = Option.fromUndefinedOr(fields["argument-hint"]);
      const call = pipe(
        hint,
        Option.filter(Str.isNonEmpty),
        Option.match({
          onNone: () => `/${plugin}:${name}`,
          onSome: (text) => `/${plugin}:${name} ${text}`,
        }),
      );
      const scene = sceneOf(Str.trim(fields.description ?? EMPTY));
      return `| ${cell(`\`${call}\``)} | ${cell(scene)} | ${targetOf(fields, frontmatter.body)} |`;
    }),
  );

const skillsTable = (skills: readonly PluginSkill[]): string =>
  pipe(skills, Arr.map(rowOf), Arr.getSomes, (rows) => [...HEADER, ...rows], Arr.join("\n"));

const withSkillsTable = (readme: string, table: string): string => {
  const block = `${SKILLS_START}\n${table}\n${SKILLS_END}`;
  const start = Str.indexOf(SKILLS_START)(readme);
  const end = Str.indexOf(SKILLS_END)(readme);
  return pipe(
    Option.all([start, end]),
    Option.filter(([from, to]) => to > from),
    Option.match({
      onNone: () => `${Str.trimEnd(readme)}\n\n## スキル\n\n${block}\n`,
      onSome: ([from, to]) =>
        `${Str.slice(START, from)(readme)}${block}${Str.slice(to + SKILLS_END.length)(readme)}`,
    }),
  );
};

const syncReadme = Effect.fn("syncReadme")(function* syncReadme({ directory, skills }: Plugin) {
  const files = yield* RepositoryFiles;
  const file = files.join(directory, README_FILE);
  const text = yield* files.readFile(file);
  const current = Option.getOrElse(text, () => EMPTY);
  const expected = withSkillsTable(current, skillsTable(skills));
  if (expected === current) {
    return [];
  }
  yield* files.writeFile(file, expected);
  return [
    problem(
      file,
      `The skills table between ${SKILLS_START} and ${SKILLS_END} is generated from the SKILL.md frontmatter of the plugin. msch rewrote it; commit the result.`,
    ),
  ];
});

/** @internal */
export const checkReadmeSkills = Effect.fn("checkReadmeSkills")(function* checkReadmeSkills(
  root: string,
) {
  const plugins = yield* pluginsIn(root);
  const withSkills = pipe(
    plugins,
    Arr.filter(({ skills }) => Arr.isReadonlyArrayNonEmpty(skills)),
  );
  const found = yield* Effect.forEach(withSkills, syncReadme, { concurrency: "unbounded" });
  return Arr.flatten(found);
});
