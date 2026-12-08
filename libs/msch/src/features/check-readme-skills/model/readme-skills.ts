import { groupOf } from "@r_masseater/node-repo/text";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";

import { SKILLS_END, SKILLS_START, pluginsIn } from "#/shared/workspace/index.ts";
import type { Plugin, PluginSkill } from "#/shared/workspace/index.ts";

/**
 * Rule that keeps a plugin README's skills table generated from SKILL.md frontmatter.
 * @hime5 msch.readme-skills.rule
 */
const RULE: RuleName = "readme-skills";

/**
 * Document in each plugin directory that lists its skills.
 * @hime5 msch.readme-skills.readme-file
 */
const README_FILE = "README.md";

/**
 * Leading sentence of a skill description, ending at a Japanese or English full stop, used as the
 * when-to-use cell.
 * @hime5 msch.readme-skills.first-sentence
 */
const FIRST_SENTENCE = /^[\s\S]*?(?:。|\.(?=\s|$))/u;

/**
 * Backticked plugin:skill reference that a command-only skill delegates to.
 * @hime5 msch.readme-skills.called-skill
 */
const CALLED_SKILL = /`(?<name>[a-z0-9-]+:[a-z0-9-]+)`/u;

/**
 * Blank text used for a missing description, target or README.
 * @hime5 msch.readme-skills.empty
 */
const EMPTY = "";

/**
 * Offset of the README's beginning when splicing the table in.
 * @hime5 msch.readme-skills.start
 */
const START = 0;

/**
 * Markdown row separating the skills table's header from its rows.
 * @hime5 msch.readme-skills.divider
 */
const DIVIDER = "| --- | --- | --- |";

/**
 * Unescaped pipe that splits a table row into cells.
 * @hime5 msch.readme-skills.cell-border
 */
const CELL_BORDER = /(?<!\\)\|/u;

/**
 * Divider cell with optional alignment colons, normalized when comparing tables.
 * @hime5 msch.readme-skills.divider-cell
 */
const DIVIDER_CELL = /^:?-+:?$/u;

/**
 * Line that is a Markdown table row.
 * @hime5 msch.readme-skills.table-row
 */
const TABLE_ROW = /^\|.*\|$/u;

/** Section heading and table header written in the README's language. */
type Labels = Readonly<{ heading: string; header: string }>;

/**
 * Heading and header for plugins kept in Japanese, which are not published.
 * @hime5 msch.readme-skills.japanese-labels
 */
const JAPANESE_LABELS: Labels = {
  heading: "## スキル",
  header: "| 呼び出し | 使う場面 | 本体のスキル |",
};

/**
 * Heading and header for plugins published to npm, written in English.
 * @hime5 msch.readme-skills.english-labels
 */
const ENGLISH_LABELS: Labels = {
  heading: "## Skills",
  header: "| Command | When to use | Skill it runs |",
};

/** Frontmatter fields of a SKILL.md that shape its README row. */
const SkillFields = Schema.Struct({
  description: Schema.optionalKey(Schema.String),
  "argument-hint": Schema.optionalKey(Schema.String),
  "disable-model-invocation": Schema.optionalKey(Schema.Boolean),
});

/** Reads the README-relevant frontmatter fields, giving none for an unexpected shape. */
const decodeFields = Schema.decodeUnknownOption(SkillFields);

/** Builds a readme-skills finding for a file. */
const problem = problemInFile(RULE);

/** Escapes pipes and flattens newlines so text fits in one Markdown table cell. */
const cell = (text: string): string =>
  pipe(text, Str.replaceAll("|", String.raw`\|`), Str.replaceAll("\n", " "));

/** Takes the first sentence of a skill description as its when-to-use summary. */
const sceneOf = (description: string): string =>
  pipe(
    Option.fromNullishOr(FIRST_SENTENCE.exec(description)),
    Option.flatMap(Arr.head),
    Option.getOrElse(() => description),
  );

/** Names the skill that a command-only skill runs, or nothing for a skill the model may invoke. */
const targetOf = (fields: typeof SkillFields.Type, body: string): string =>
  pipe(
    Option.liftPredicate(body, () => fields["disable-model-invocation"] === true),
    Option.flatMap((text) => groupOf("name")(CALLED_SKILL.exec(text))),
    Option.map((name) => `\`${name}\``),
    Option.getOrElse(() => EMPTY),
  );

/**
 * Writes the table row of one skill: its slash command with argument hint, its scene and its
 * target.
 */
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

/** Builds the full skills table of a plugin in the README's language. */
const skillsTable = (skills: readonly PluginSkill[], { header }: Labels): string =>
  pipe(skills, Arr.map(rowOf), Arr.getSomes, (rows) => [header, DIVIDER, ...rows], Arr.join("\n"));

/**
 * Normalizes spacing and divider alignment of a table row so formatter changes do not count as
 * drift.
 */
const canonicalRow = (line: string): string =>
  pipe(
    Str.split(CELL_BORDER)(line),
    Arr.map(Str.trim),
    Arr.map(Str.replace(DIVIDER_CELL, "---")),
    Arr.join("|"),
  );

/**
 * Normalizes one README line, dropping blank lines and normalizing table rows inside the generated
 * block.
 */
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

/** Normalizes the generated block of a README so formatting differences are not reported. */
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

/** README text with the table and heading to place into it. */
type Section = Readonly<{ readme: string; table: string; heading: string }>;

/**
 * Replaces the generated block between the markers, or appends a heading and block when the markers
 * are absent.
 */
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

/**
 * Rewrites a plugin README when its skills table drifts from the frontmatter and reports that it
 * did.
 */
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

/** Chooses English labels for published plugins and Japanese ones otherwise. */
const labelsOf = ({ published }: Plugin): Labels =>
  pipe(
    Option.liftPredicate(ENGLISH_LABELS, () => published),
    Option.getOrElse(() => JAPANESE_LABELS),
  );

/**
 * Regenerates the skills table of every plugin README and reports each README it had to rewrite.
 * @internal
 */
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
