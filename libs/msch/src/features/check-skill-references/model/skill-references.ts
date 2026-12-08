import { groupOf } from "@r_masseater/node-repo/text";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { FRONTMATTER } from "#/shared/lib/frontmatter.ts";
import { INDEX_SKILL } from "#/shared/lib/index-skill.ts";
import { namesSkill, pluginsIn } from "#/shared/workspace/index.ts";
import type { PluginSkill } from "#/shared/workspace/index.ts";

import { skillLinkProblems } from "./skill-links.ts";

/**
 * Rule reporting broken or misplaced references between skills.
 * @hime5 msch.skill-references.rule
 */
const RULE: RuleName = "skill-reference";

/**
 * Name prefix marking a skill as an entry the owner invokes.
 * @hime5 msch.skill-references.owner-prefix
 */
const OWNER_PREFIX = "do-";

/**
 * Extension of the skill documents scanned for references.
 * @hime5 msch.skill-references.markdown
 */
const MARKDOWN = ".md";

/**
 * How many skills or documents are read at once.
 * @hime5 msch.skill-references.concurrency
 */
const CONCURRENCY = 16;

/**
 * Longest body an owner entry may have, since it is a request the owner would type.
 * @hime5 msch.skill-references.most-owner-lines
 */
const MOST_OWNER_LINES = 4;

/**
 * Matches a skill-like name in backticks that is not a link.
 * @hime5 msch.skill-references.named-in-backticks
 */
const NAMED_IN_BACKTICKS = /`(?<name>[a-z0-9]+(?:-[a-z0-9]+)*)`(?!\]\()/gu;

/**
 * Matches a plugin-qualified skill name in backticks.
 * @hime5 msch.skill-references.called-skill
 */
const CALLED_SKILL = /`(?<name>[a-z0-9-]+:[a-z0-9-]+)`/gu;

/**
 * Matches a list item line, which an owner entry must not contain.
 * @hime5 msch.skill-references.list-item
 */
const LIST_ITEM = /^\s*(?:[-*]|\d+\.)\s/u;

/**
 * Matches a tool or command named in an owner entry, which belongs to the called skill instead.
 * @hime5 msch.skill-references.tool-name
 */
const TOOL_NAME = /ツール|\bgh\b|\bgit\b|\bcurl\b|\bclaude\b|\bvp\b|\bbun\b/u;

/**
 * Separator between a plugin name and a skill name.
 * @hime5 msch.skill-references.qualifier
 */
const QUALIFIER = ":";

/** Builds a file finding under the skill reference rule. */
const problem = problemInFile(RULE);

/** Collects the captured names of every match of a pattern in a text. */
const groupsOf = (pattern: RegExp, text: string): readonly string[] =>
  pipe(
    Arr.fromIterable(Str.matchAll(pattern)(text)),
    Arr.flatMap((found) => Option.toArray(groupOf("name")(found))),
  );

/** Tells whether a skill is named as an owner entry. */
const isOwnerEntry = ({ name }: PluginSkill): boolean => Str.startsWith(OWNER_PREFIX)(name);

/** Tells whether the model is barred from invoking a skill. */
const isOwnerOnly = ({ frontmatter }: PluginSkill): boolean =>
  frontmatter.fields["disable-model-invocation"] === true;

/** Complains when an owner entry can still be invoked by the model. */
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

/** Lists the non-empty lines of a skill body without its heading. */
const bodyLines = (skill: PluginSkill): readonly string[] =>
  pipe(
    Str.split("\n")(skill.frontmatter.body),
    Arr.filter((line) => Str.isNonEmpty(Str.trim(line)) && !Str.startsWith("# ")(line)),
  );

/** Complains when an owner entry is long or a list, reading as a procedure instead of a request. */
const procedureMessage = (skill: PluginSkill): Option.Option<string> => {
  const lines = bodyLines(skill);
  return Option.liftPredicate(
    `is a procedure, but an owner entry is a request the owner would type: at most ${MOST_OWNER_LINES} lines and no list.`,
    () =>
      lines.length > MOST_OWNER_LINES ||
      pipe(
        lines,
        Arr.some((line) => LIST_ITEM.test(line)),
      ),
  );
};

/** Complains when an owner entry names a tool or command. */
const toolMessage = (skill: PluginSkill): Option.Option<string> =>
  Option.liftPredicate("names a tool or command, but the means belong to the skill it calls.", () =>
    TOOL_NAME.test(skill.source),
  );

/** Tells whether a qualified skill name points to an owner entry. */
const isOwnerTarget = (name: string): boolean =>
  pipe(Str.split(QUALIFIER)(name), Arr.last, Option.exists(Str.startsWith(OWNER_PREFIX)));

/** Complains when an owner entry calls a skill that does not exist or is another owner entry. */
const calledMessage = (
  skill: PluginSkill,
  qualified: ReadonlySet<string>,
): Option.Option<string> => {
  const called = groupsOf(CALLED_SKILL, skill.source);
  const broken = pipe(
    called,
    Arr.filter((name) => !qualified.has(name) || isOwnerTarget(name)),
  );
  return Option.liftPredicate(
    `must name the skills it calls as plugin:skill, and each must exist and not be an owner entry (${Arr.join(broken, ", ")}).`,
    () => !Arr.isReadonlyArrayNonEmpty(called) || Arr.isReadonlyArrayNonEmpty(broken),
  );
};

/** Collects the complaints that apply only to owner entries. */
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

/** Reports what is wrong with a skill as an owner entry. */
const ownerProblems = (skill: PluginSkill, qualified: ReadonlySet<string>): readonly Problem[] =>
  pipe(
    [prefixMessage(skill), ...ownerOnlyMessages(skill, qualified)],
    Arr.getSomes,
    Arr.map((message) => problem(skill.file, message)),
  );

/** Reports names in the hub skill that are not skills. */
const hubProblems = (hub: PluginSkill, names: ReadonlySet<string>): readonly Problem[] =>
  pipe(
    groupsOf(NAMED_IN_BACKTICKS, hub.source),
    Arr.filter((name) => !names.has(name)),
    Arr.map((name) => problem(hub.file, `names ${name}, which is not a skill.`)),
  );

/** Reports other skills named in one document of a skill, since only the hub names skills. */
const documentProblems = Effect.fn("documentProblems")(function* documentProblems(
  { file, hub }: { readonly file: string; readonly hub: PluginSkill },
  skill: PluginSkill,
  others: readonly PluginSkill[],
) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(file);
  const body = text.pipe(
    Option.getOrElse(() => ""),
    Str.replace(FRONTMATTER, ""),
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

/** Reports skill names in every document of a skill other than the hub. */
const spokeProblems = Effect.fn("spokeProblems")(function* spokeProblems(
  hub: PluginSkill,
  skill: PluginSkill,
  others: readonly PluginSkill[],
) {
  const documents = pipe(skill.files, Arr.filter(Str.endsWith(MARKDOWN)));
  const found = yield* Effect.forEach(
    documents,
    (file) => documentProblems({ file, hub }, skill, others),
    {
      concurrency: CONCURRENCY,
    },
  );
  return Arr.flatten(found);
});

/** Reports broken names in the hub and skill names in the other skills. */
const referencesFrom = Effect.fn("referencesFrom")(function* referencesFrom(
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

/**
 * Checks owner entries and the references between skills in every plugin.
 * @internal
 */
export const checkSkillReferences = Effect.fn("checkSkillReferences")(
  function* checkSkillReferences(root: string) {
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
    const hub = Arr.findFirst(skills, ({ file }) => INDEX_SKILL.test(file));
    const hubbed = yield* Option.match(hub, {
      onNone: () => Effect.succeed<readonly Problem[]>([]),
      onSome: (found) => referencesFrom(found, skills),
    });
    const linked = yield* skillLinkProblems(skills);
    return [...owners, ...hubbed, ...linked];
  },
);
