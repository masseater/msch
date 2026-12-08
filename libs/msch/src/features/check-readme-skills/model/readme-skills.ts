import { groupOf } from "@r_masseater/node-repo/text";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";

import { SKILLS_END, SKILLS_START, pluginsIn } from "#/shared/workspace/index.ts";
import type { Plugin, PluginSkill } from "#/shared/workspace/index.ts";

/** @hime5 msch.readme-skills.rule Rule that keeps a plugin README's skills table generated from SKILL.md frontmatter. */
const RULE: RuleName = "readme-skills";

/** @hime5 msch.readme-skills.readme-file Document in each plugin directory that lists its skills. */
const README_FILE = "README.md";

/** @hime5 msch.readme-skills.first-sentence Leading sentence of a skill description, ending at a Japanese or English full stop, used as the when-to-use cell. */
const FIRST_SENTENCE = /^[\s\S]*?(?:。|\.(?=\s|$))/u;

/** @hime5 msch.readme-skills.called-skill Backticked plugin:skill reference that a command-only skill delegates to. */
const CALLED_SKILL = /`(?<name>[a-z0-9-]+:[a-z0-9-]+)`/u;

/** @hime5 msch.readme-skills.empty Blank text used for a missing description, target or README. */
const EMPTY = "";

/** @hime5 msch.readme-skills.start Offset of the README's beginning when splicing the table in. */
const START = 0;

/** @hime5 msch.readme-skills.divider Markdown row separating the skills table's header from its rows. */
const DIVIDER = "| --- | --- | --- |";

/** @hime5 msch.readme-skills.cell-border Unescaped pipe that splits a table row into cells. */
const CELL_BORDER = /(?<!\\)\|/u;

/** @hime5 msch.readme-skills.divider-cell Divider cell with optional alignment colons, normalized when comparing tables. */
const DIVIDER_CELL = /^:?-+:?$/u;

/** @hime5 msch.readme-skills.table-row Line that is a Markdown table row. */
const TABLE_ROW = /^\|.*\|$/u;

type Labels = Readonly<{ heading: string; header: string }>;

/** @hime5 msch.readme-skills.japanese-labels Heading and header for plugins kept in Japanese, which are not published. */
const JAPANESE_LABELS: Labels = {
  heading: "## スキル",
  header: "| 呼び出し | 使う場面 | 本体のスキル |",
};

/** @hime5 msch.readme-skills.english-labels Heading and header for plugins published to npm, written in English. */
const ENGLISH_LABELS: Labels = {
  heading: "## Skills",
  header: "| Command | When to use | Skill it runs |",
};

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

const skillsTable = (skills: readonly PluginSkill[], { header }: Labels): string =>
  pipe(skills, Arr.map(rowOf), Arr.getSomes, (rows) => [header, DIVIDER, ...rows], Arr.join("\n"));

const canonicalRow = (line: string): string =>
  pipe(
    Str.split(CELL_BORDER)(line),
    Arr.map(Str.trim),
    Arr.map(Str.replace(DIVIDER_CELL, "---")),
    Arr.join("|"),
  );

const canonicalLine = (inside: boolean, line: string): Option.Option<string> => {
  const trimmed = Str.trim(line);
  if (!inside) {
    return Option.some(line);
  }
  if (Str.isEmpty(trimmed)) {
    return Option.none();
  }
  if (TABLE_ROW.test(trimmed)) {
    return Option.some(canonicalRow(trimmed));
  }
  return Option.some(line);
};

const canonical = (readme: string): string =>
  pipe(
    Str.split("\n")(readme),
    Arr.mapAccum(false, (inside, line) => {
      const opened = inside || Str.includes(SKILLS_START)(line);
      return [opened && !Str.includes(SKILLS_END)(line), canonicalLine(inside, line)] as const;
    }),
    ([, lines]) => Arr.getSomes(lines),
    Arr.join("\n"),
  );

type Section = Readonly<{ readme: string; table: string; heading: string }>;

const withSkillsTable = ({ readme, table, heading }: Section): string => {
  const block = `${SKILLS_START}\n\n${table}\n\n${SKILLS_END}`;
  const start = Str.indexOf(SKILLS_START)(readme);
  const end = Str.indexOf(SKILLS_END)(readme);
  return pipe(
    Option.all([start, end]),
    Option.filter(([from, to]) => to > from),
    Option.match({
      onNone: () => `${Str.trimEnd(readme)}\n\n${heading}\n\n${block}\n`,
      onSome: ([from, to]) =>
        `${Str.slice(START, from)(readme)}${block}${Str.slice(to + SKILLS_END.length)(readme)}`,
    }),
  );
};

const syncReadme = Effect.fn("syncReadme")(function* syncReadme(
  { directory, skills }: Plugin,
  labels: Labels,
) {
  const files = yield* RepositoryFiles;
  const file = files.join(directory, README_FILE);
  const text = yield* files.readFile(file);
  const current = Option.getOrElse(text, () => EMPTY);
  const expected = withSkillsTable({
    readme: current,
    table: skillsTable(skills, labels),
    heading: labels.heading,
  });
  if (canonical(expected) === canonical(current)) {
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

const labelsOf = ({ published }: Plugin): Labels =>
  pipe(
    Option.liftPredicate(ENGLISH_LABELS, () => published),
    Option.getOrElse(() => JAPANESE_LABELS),
  );

/** @internal */
export const checkReadmeSkills = Effect.fn("checkReadmeSkills")(function* checkReadmeSkills(
  root: string,
) {
  const plugins = yield* pluginsIn(root);
  const withSkills = pipe(
    plugins,
    Arr.filter(({ skills }) => Arr.isReadonlyArrayNonEmpty(skills)),
  );
  const found = yield* Effect.forEach(
    withSkills,
    (plugin) => syncReadme(plugin, labelsOf(plugin)),
    { concurrency: "unbounded" },
  );
  return Arr.flatten(found);
});
