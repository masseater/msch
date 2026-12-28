import { SKILLS_END, SKILLS_START } from "@r_masseater/msch-vocabulary";
import { readGfm } from "@r_masseater/msch-workspace/gfm-markdown";
import { pluginsIn } from "@r_masseater/msch-workspace/workspace";
import { markdownTable, toJson } from "@r_masseater/quinvaro";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";
import { split } from "sentence-splitter";

import { destinationsIn } from "#/check-skill-references/index.ts";

type Plugin = Effect.Success<ReturnType<typeof pluginsIn>>[number];
type PluginSkill = Effect.Success<ReturnType<typeof pluginsIn>>[number]["skills"][number];

type TableRow = Parameters<ReturnType<typeof markdownTable>>[0][number];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.readme-skills.rule */
const RULE: RuleName = "readme-skills";

/** @hime5 msch.readme-skills.readme-file */
const README_FILE = "README.md";

/** @hime5 msch.readme-skills.skill-link */
const SKILL_LINK = "skill:";

/** @hime5 msch.readme-skills.link-qualifier */
const LINK_QUALIFIER = "#";

/** @hime5 msch.readme-skills.command-qualifier */
const COMMAND_QUALIFIER = ":";

/** @hime5 msch.readme-skills.empty */
const EMPTY = "";

/** @hime5 msch.readme-skills.start */
const START = 0;

/** @hime5 msch.readme-skills.next */
const NEXT = 1;

/** @hime5 msch.readme-skills.labels */
type Labels = Readonly<{ heading: string; call: string; scene: string; target: string }>;

/** @hime5 msch.readme-skills.japanese-labels */
const JAPANESE_LABELS: Labels = {
  heading: "## スキル",
  call: "呼び出し",
  scene: "使う場面",
  target: "本体のスキル",
};

/** @hime5 msch.readme-skills.english-labels */
const ENGLISH_LABELS: Labels = {
  heading: "## Skills",
  call: "Command",
  scene: "When to use",
  target: "Skill it runs",
};

/** @hime5 msch.readme-skills.skill-fields */
const SkillFields = Schema.Struct({
  description: Schema.optionalKey(Schema.String),
  "argument-hint": Schema.optionalKey(Schema.String),
  "disable-model-invocation": Schema.optionalKey(Schema.Boolean),
});

const decodeFields = Schema.decodeUnknownOption(SkillFields);

const problem = problemInFile(RULE);

const sceneOf = (description: string): string =>
  pipe(
    split(description),
    Arr.findFirst((node) => node.type === "Sentence"),
    Option.map((node) => node.raw),
    Option.getOrElse(() => description),
  );

const targetOf = (fields: typeof SkillFields.Type, body: string): string =>
  pipe(
    Option.liftPredicate(body, () => fields["disable-model-invocation"] === true),
    Option.flatMap((text) =>
      pipe(destinationsIn(readGfm(text)), Arr.findFirst(Str.startsWith(SKILL_LINK))),
    ),
    Option.map(
      (link) =>
        `\`${pipe(link, Str.slice(SKILL_LINK.length), Str.replace(LINK_QUALIFIER, COMMAND_QUALIFIER))}\``,
    ),
    Option.getOrElse(() => EMPTY),
  );

const rowOf =
  (labels: Labels) =>
  ({ plugin, name, frontmatter }: PluginSkill): Option.Option<TableRow> =>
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
        return {
          [labels.call]: `\`${call}\``,
          [labels.scene]: scene,
          [labels.target]: targetOf(fields, frontmatter.body),
        };
      }),
    );

const skillsTable = (skills: readonly PluginSkill[], labels: Labels): string =>
  pipe(
    skills,
    Arr.map(rowOf(labels)),
    Arr.getSomes,
    markdownTable([labels.call, labels.scene, labels.target]),
  );

type Tree = ReturnType<typeof readGfm>;

type Node = Tree["children"][number];

/** @hime5 msch.readme-skills.block */
type Block = Readonly<{ from: number; to: number; inside: readonly Node[] }>;

const startOf = (node: Node): Option.Option<number> =>
  pipe(
    Option.fromNullishOr(node.position),
    Option.flatMap(({ start }) => Option.fromNullishOr(start.offset)),
  );

const endOf = (node: Node): Option.Option<number> =>
  pipe(
    Option.fromNullishOr(node.position),
    Option.flatMap(({ end }) => Option.fromNullishOr(end.offset)),
  );

const markerIndex =
  (marker: string) =>
  (node: Node): Option.Option<number> => {
    if (node.type === "html") {
      return Str.indexOf(marker)(node.value);
    }
    return Option.none();
  };

const offsetOfMarker =
  (marker: string) =>
  (node: Node): Option.Option<number> =>
    pipe(
      startOf(node),
      Option.flatMap((start) => Option.map(markerIndex(marker)(node), (index) => start + index)),
    );

const childNodesOf = (node: Node): readonly Node[] => {
  if ("children" in node) {
    const children: readonly Node[] = node.children;
    return children;
  }
  return [];
};

const allNodesIn = (nodes: readonly Node[]): readonly Node[] =>
  pipe(
    nodes,
    Arr.flatMap((node) => [node, ...allNodesIn(childNodesOf(node))]),
  );

const nodesWithin =
  (from: number, to: number) =>
  (nodes: readonly Node[]): readonly Node[] =>
    pipe(
      nodes,
      Arr.flatMap((node) => {
        const bounds = Option.all({ start: startOf(node), end: endOf(node) });
        if (Option.isNone(bounds)) {
          return [];
        }
        const { start, end } = bounds.value;
        if (start > from && end <= to) {
          return [node];
        }
        if (end <= from || start >= to) {
          return [];
        }
        return nodesWithin(from, to)(childNodesOf(node));
      }),
    );

const sameNodeClosing = (node: Node, startOffset: number): Option.Option<number> => {
  if (node.type !== "html") {
    return Option.none();
  }
  return pipe(
    startOf(node),
    Option.flatMap((nodeStart) => {
      const afterStart = startOffset - nodeStart + SKILLS_START.length;
      return pipe(
        Str.slice(afterStart)(node.value),
        Str.indexOf(SKILLS_END),
        Option.map((relative) => startOffset + SKILLS_START.length + relative),
      );
    }),
  );
};

const closingOffsetOf = (
  all: readonly Node[],
  opening: number,
  from: number,
): Option.Option<number> =>
  pipe(
    Arr.get(all, opening),
    Option.flatMap((node) => sameNodeClosing(node, from)),
    Option.orElse(() =>
      pipe(
        all,
        Arr.drop(opening + NEXT),
        Arr.map(offsetOfMarker(SKILLS_END)),
        Arr.getSomes,
        Arr.head,
      ),
    ),
  );

const blockOf = (readme: string): Option.Option<Block> => {
  const { children } = readGfm(readme);
  const all = allNodesIn(children);
  return Option.gen(function* blockBetweenMarkers() {
    const opening = yield* Arr.findFirstIndex(all, (node) =>
      Option.isSome(offsetOfMarker(SKILLS_START)(node)),
    );
    const from = yield* pipe(Arr.get(all, opening), Option.flatMap(offsetOfMarker(SKILLS_START)));
    const to = yield* closingOffsetOf(all, opening, from);
    return {
      from,
      to: to + SKILLS_END.length,
      inside: nodesWithin(from + SKILLS_START.length, to)(children),
    };
  });
};

const textBetween = (readme: string, first: Node, last: Node): string =>
  pipe(
    Option.all({ from: startOf(first), to: endOf(last) }),
    Option.map(({ from, to }) => Str.slice(from, to)(readme)),
    Option.getOrElse(() => EMPTY),
  );

const cellText = (readme: string, tableCell: { readonly children: readonly Node[] }): string =>
  pipe(
    Option.all({ first: Arr.head(tableCell.children), last: Arr.last(tableCell.children) }),
    Option.map(({ first, last }) => textBetween(readme, first, last)),
    Option.getOrElse(() => EMPTY),
  );

const canonicalNode = (readme: string, node: Node): string => {
  if (node.type !== "table") {
    return Str.trim(textBetween(readme, node, node));
  }
  return toJson(
    pipe(
      node.children,
      Arr.map((row) =>
        pipe(
          row.children,
          Arr.map((tableCell) => cellText(readme, tableCell)),
        ),
      ),
    ),
  );
};

const canonical = (readme: string): string =>
  pipe(
    blockOf(readme),
    Option.map(({ inside }) =>
      toJson(
        pipe(
          inside,
          Arr.map((node) => canonicalNode(readme, node)),
        ),
      ),
    ),
    Option.getOrElse(() => EMPTY),
  );

/** @hime5 msch.readme-skills.section */
type Section = Readonly<{ readme: string; table: string; heading: string }>;

const withSkillsTable = ({ readme, table, heading }: Section): string => {
  const block = `${SKILLS_START}\n\n${table}\n\n${SKILLS_END}`;
  return pipe(
    blockOf(readme),
    Option.match({
      onNone: () => `${Str.trimEnd(readme)}\n\n${heading}\n\n${block}\n`,
      onSome: ({ from, to }) => `${Str.slice(START, from)(readme)}${block}${Str.slice(to)(readme)}`,
    }),
  );
};

const syncReadme = Effect.fn(function* syncReadme({ directory, skills }: Plugin, labels: Labels) {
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
export const checkReadmeSkills = Effect.fn(function* checkReadmeSkills(root: string) {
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
