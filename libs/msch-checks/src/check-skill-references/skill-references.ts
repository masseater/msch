import { MARKDOWN_EXTENSION } from "@r_masseater/glossary";
import { stripFrontmatter } from "@r_masseater/msch-workspace/frontmatter";
import { readGfm } from "@r_masseater/msch-workspace/gfm-markdown";
import { isIndexSkill } from "@r_masseater/msch-workspace/index-skill";
import { namesSkill, pluginsIn } from "@r_masseater/msch-workspace/workspace";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Predicate, String as Str, pipe } from "effect";

import { destinationsIn, skillLinkProblems } from "./skill-links.ts";

type PluginSkill = Effect.Success<ReturnType<typeof pluginsIn>>[number]["skills"][number];

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.skill-references.rule */
const RULE: RuleName = "skill-reference";

/** @hime5 msch.skill-references.owner-prefix */
const OWNER_PREFIX = "do-";

/** @hime5 msch.skill-references.concurrency */
const CONCURRENCY = 16;

/** @hime5 msch.skill-references.most-owner-lines */
const MOST_OWNER_LINES = 4;

/** @hime5 msch.skill-references.skill-link */
const SKILL_LINK = "skill:";

/** @hime5 msch.skill-references.tool-words */
const TOOL_WORDS: readonly string[] = ["gh", "git", "curl", "claude", "vp", "bun"];

/** @hime5 msch.skill-references.tool-word-ja */
const TOOL_WORD_JA = "ツール";

/** @hime5 msch.skill-references.qualifier */
const QUALIFIER = "#";

/** @hime5 msch.skill-references.start */
const START = 0;

/** @hime5 msch.skill-references.previous-offset */
const PREVIOUS_OFFSET = 1;

const problem = problemInFile(RULE);

const isLowerAlnum = (ch: string): boolean => (ch >= "a" && ch <= "z") || (ch >= "0" && ch <= "9");

const isWordChar = (ch: string): boolean =>
  isLowerAlnum(ch) || (ch >= "A" && ch <= "Z") || ch === "_";

const isKebabSkillName = (value: string): boolean =>
  pipe(
    Str.split("-")(value),
    Arr.every((part) => Str.isNonEmpty(part) && Arr.every(Arr.fromIterable(part), isLowerAlnum)),
  );

const hasListNode = (node: unknown): boolean => {
  if (!Predicate.isReadonlyObject(node)) {
    return false;
  }
  if (node["type"] === "list") {
    return true;
  }
  const { children } = node;
  if (!Arr.isArray(children)) {
    return false;
  }
  return pipe(children, Arr.some(hasListNode));
};

const inlineCodesOutsideLinks = (node: unknown, insideLink = false): readonly string[] => {
  if (!Predicate.isReadonlyObject(node)) {
    return [];
  }
  if (node["type"] === "inlineCode" && Predicate.isString(node["value"]) && !insideLink) {
    return [node["value"]];
  }
  const { children } = node;
  if (!Arr.isArray(children)) {
    return [];
  }
  const nextInsideLink = insideLink || node["type"] === "link";
  return pipe(
    children,
    Arr.flatMap((child) => inlineCodesOutsideLinks(child, nextInsideLink)),
  );
};

const charBefore = (text: string, index: number): string => {
  if (index > START) {
    return Str.slice(index - PREVIOUS_OFFSET, index)(text);
  }
  return "";
};

const containsWord = (text: string, word: string, from = START): boolean =>
  Option.exists(Str.indexOf(word)(Str.slice(from)(text)), (relative) => {
    const index = from + relative;
    const before = charBefore(text, index);
    const after = Str.slice(index + word.length, index + word.length + PREVIOUS_OFFSET)(text);
    const boundedBefore = Str.isEmpty(before) || !isWordChar(before);
    const boundedAfter = Str.isEmpty(after) || !isWordChar(after);
    if (boundedBefore && boundedAfter) {
      return true;
    }
    return containsWord(text, word, index + PREVIOUS_OFFSET);
  });

const namesTool = (source: string): boolean =>
  Str.includes(TOOL_WORD_JA)(source) ||
  pipe(
    TOOL_WORDS,
    Arr.some((word) => containsWord(source, word)),
  );

const isOwnerEntry = ({ name }: PluginSkill): boolean => Str.startsWith(OWNER_PREFIX)(name);

const isOwnerOnly = ({ frontmatter }: PluginSkill): boolean =>
  frontmatter.fields["disable-model-invocation"] === true;

const prefixMessage = (skill: PluginSkill): Option.Option<string> =>
  pipe(
    Option.liftPredicate(
      `starts with ${OWNER_PREFIX} but the model can still invoke it. Add disable-model-invocation: true.`,
      () => isOwnerEntry(skill) && !isOwnerOnly(skill),
    ),
    Option.orElse(() =>
      Option.liftPredicate(
        `is owner-only but its name does not start with ${OWNER_PREFIX}. Rename it.`,
        () => isOwnerOnly(skill) && !isOwnerEntry(skill),
      ),
    ),
  );

const nonProseNode = (node: ReturnType<typeof readGfm>["children"][number]): boolean =>
  node.type === "heading" || node.type === "html" || node.type === "definition";

const linesOfNode =
  (body: string) =>
  (node: ReturnType<typeof readGfm>["children"][number]): readonly number[] =>
    Option.fromUndefinedOr(node.position).pipe(
      Option.map(({ start, end }) =>
        pipe(
          Str.slice(start.offset ?? START, end.offset ?? body.length)(body),
          Str.split("\n"),
          Arr.map((line, index) =>
            Option.liftPredicate(start.line + index, () => Str.isNonEmpty(Str.trim(line))),
          ),
          Arr.getSomes,
        ),
      ),
      Option.getOrElse((): readonly number[] => []),
    );

const contentLineCount = (body: string): number => {
  const nodes = pipe(
    readGfm(body).children,
    Arr.filter((node) => !nonProseNode(node)),
  );
  const lines = pipe(nodes, Arr.flatMap(linesOfNode(body)));
  return new Set(lines).size;
};

const proseTextIn = (node: unknown): readonly string[] => {
  if (!Predicate.isReadonlyObject(node)) {
    return [];
  }
  if (
    (node["type"] === "text" || node["type"] === "inlineCode" || node["type"] === "code") &&
    Predicate.isString(node["value"])
  ) {
    return [node["value"]];
  }
  if (Arr.isArray(node["children"])) {
    return pipe(node["children"], Arr.flatMap(proseTextIn));
  }
  return [];
};

const procedureMessage = (skill: PluginSkill): Option.Option<string> => {
  const lineCount = contentLineCount(skill.frontmatter.body);
  const tree = readGfm(skill.frontmatter.body);
  return Option.liftPredicate(
    `is a procedure, but an owner entry is a request the owner would type: at most ${MOST_OWNER_LINES} lines and no list.`,
    () => lineCount > MOST_OWNER_LINES || hasListNode(tree),
  );
};

const skillProseOf = (skill: PluginSkill): string => {
  const description = Option.fromNullishOr(skill.frontmatter.fields["description"]).pipe(
    Option.filter(Predicate.isString),
    Option.getOrElse(() => ""),
  );
  const body = Arr.join(proseTextIn(readGfm(skill.frontmatter.body)), "\n");
  return `${description}\n${body}`;
};

const toolMessage = (skill: PluginSkill): Option.Option<string> =>
  Option.liftPredicate("names a tool or command, but the means belong to the skill it calls.", () =>
    namesTool(skillProseOf(skill)),
  );

const calledOf = (skill: PluginSkill): readonly string[] =>
  pipe(
    destinationsIn(readGfm(skill.frontmatter.body)),
    Arr.filter(Str.startsWith(SKILL_LINK)),
    Arr.map(Str.slice(SKILL_LINK.length)),
  );

const isOwnerTarget = (name: string): boolean =>
  pipe(Str.split(QUALIFIER)(name), Arr.last, Option.exists(Str.startsWith(OWNER_PREFIX)));

const calledMessage = (
  skill: PluginSkill,
  qualified: ReadonlySet<string>,
): Option.Option<string> => {
  const called = calledOf(skill);
  const broken = pipe(
    called,
    Arr.filter((name) => !qualified.has(name) || isOwnerTarget(name)),
  );
  return Option.liftPredicate(
    `must name the skills it calls as <skill:plugin#skill>, and each must exist and not be an owner entry (${Arr.join(broken, ", ")}).`,
    () => !Arr.isReadonlyArrayNonEmpty(called) || Arr.isReadonlyArrayNonEmpty(broken),
  );
};

const ownerOnlyMessages = (
  skill: PluginSkill,
  qualified: ReadonlySet<string>,
): readonly Option.Option<string>[] =>
  pipe(
    Option.liftPredicate(skill, isOwnerEntry),
    Option.toArray,
    Arr.flatMap((owner) => [
      procedureMessage(owner),
      toolMessage(owner),
      calledMessage(owner, qualified),
    ]),
  );

const ownerProblems = (skill: PluginSkill, qualified: ReadonlySet<string>): readonly Problem[] =>
  pipe(
    [prefixMessage(skill), ...ownerOnlyMessages(skill, qualified)],
    Arr.getSomes,
    Arr.map((message) => problem(skill.file, message)),
  );

const hubProblems = (hub: PluginSkill, names: ReadonlySet<string>): readonly Problem[] =>
  pipe(
    inlineCodesOutsideLinks(readGfm(hub.frontmatter.body)),
    Arr.filter(isKebabSkillName),
    Arr.filter((name) => !names.has(name)),
    Arr.map((name) => problem(hub.file, `names ${name}, which is not a skill.`)),
  );

const documentProblems = Effect.fn(function* documentProblems(
  { file, hub }: { readonly file: string; readonly hub: PluginSkill },
  skill: PluginSkill,
  others: readonly PluginSkill[],
) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(file);
  const body = text.pipe(
    Option.getOrElse(() => ""),
    stripFrontmatter,
  );
  return pipe(
    others,
    Arr.filter((other) => other.name !== skill.name && namesSkill(other.name)(body)),
    Arr.map((other) =>
      problem(
        file,
        `names ${other.name}. Only ${hub.name} names other skills; point to it from the hub instead.`,
      ),
    ),
  );
});

const spokeProblems = Effect.fn(function* spokeProblems(
  hub: PluginSkill,
  skill: PluginSkill,
  others: readonly PluginSkill[],
) {
  const documents = pipe(skill.files, Arr.filter(Str.endsWith(MARKDOWN_EXTENSION)));
  const found = yield* Effect.forEach(
    documents,
    (file) => documentProblems({ file, hub }, skill, others),
    {
      concurrency: CONCURRENCY,
    },
  );
  return Arr.flatten(found);
});

const referencesFrom = Effect.fn(function* referencesFrom(
  hub: PluginSkill,
  skills: readonly PluginSkill[],
) {
  const others = pipe(
    skills,
    Arr.filter((skill) => skill.name !== hub.name && !isOwnerEntry(skill)),
  );
  const spokes = yield* Effect.forEach(others, (skill) => spokeProblems(hub, skill, others), {
    concurrency: CONCURRENCY,
  });
  const names = new Set(
    pipe(
      skills,
      Arr.map(({ name }) => name),
    ),
  );
  return [...hubProblems(hub, names), ...Arr.flatten(spokes)];
});

/** @internal */
export const checkSkillReferences = Effect.fn(function* checkSkillReferences(root: string) {
  const plugins = yield* pluginsIn(root);
  const skills = pipe(
    plugins,
    Arr.flatMap(({ skills: own }) => own),
  );
  const qualified = new Set(
    pipe(
      skills,
      Arr.map(({ plugin, name }) => `${plugin}${QUALIFIER}${name}`),
    ),
  );
  const owners = pipe(
    skills,
    Arr.flatMap((skill) => ownerProblems(skill, qualified)),
  );
  const hub = Arr.findFirst(skills, ({ file }) => isIndexSkill(file));
  const hubbed = yield* Option.match(hub, {
    onNone: () => Effect.succeed<readonly Problem[]>([]),
    onSome: (found) => referencesFrom(found, skills),
  });
  const linked = yield* skillLinkProblems(skills);
  return [...owners, ...hubbed, ...linked];
});
