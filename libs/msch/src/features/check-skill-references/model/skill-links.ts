import { groupOf } from "@r_masseater/node-repo/text";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import type { PluginSkill } from "#/shared/workspace/index.ts";

/**
 * Rule that a link into another skill's files is reported under.
 * @hime5 msch.skill-links.rule
 */
const RULE: RuleName = "skill-reference";
/**
 * Extension of the skill documents whose links are read.
 * @hime5 msch.skill-links.markdown
 */
const MARKDOWN = ".md";
/**
 * How many skills and documents are read at once.
 * @hime5 msch.skill-links.concurrency
 */
const CONCURRENCY = 16;
/**
 * Path step from a document to its folder, so a link resolves against the folder.
 * @hime5 msch.skill-links.parent
 */
const PARENT = "..";
/**
 * Separator between a skill folder and the files inside it.
 * @hime5 msch.skill-links.separator
 */
const SEPARATOR = "/";
/**
 * Matches a Markdown link and captures its target without the fragment.
 * @hime5 msch.skill-links.link
 */
const LINK = /\]\((?<target>[^)\s#]+)(?:#[^)\s]*)?\)/gu;
/**
 * Matches a link target with a URL scheme, which points outside the repository.
 * @hime5 msch.skill-links.scheme
 */
const SCHEME = /^[a-z][a-z0-9+.-]*:/iu;

/**
 * Builds a finding of this rule in a given file.
 * @hime5 msch.skill-links.problem
 */
const problem = problemInFile(RULE);

/** Relative link targets written in a document. */
const targetsOf = (text: string): readonly string[] =>
  pipe(
    Arr.fromIterable(Str.matchAll(LINK)(text)),
    Arr.flatMap((found) => Option.toArray(groupOf("target")(found))),
    Arr.filter((target) => !SCHEME.test(target)),
  );

/** Tells whether a resolved path lies inside a skill's folder. */
const insideSkill =
  (resolved: string) =>
  (skill: PluginSkill): boolean =>
    Str.startsWith(`${skill.directory}${SEPARATOR}`)(resolved);

/** Tells the author to point at the other skill by its skill reference instead of linking its file. */
const message = (target: string, skill: PluginSkill): string =>
  `links ${target}, a file of the skill ${skill.name}. Point to another skill as <skill:${skill.plugin}#${skill.name}> and let that skill's own document route the reader.`;

/** A document being read, with the skill it belongs to and every skill a link could reach. */
interface Source {
  readonly files: typeof RepositoryFiles.Service;
  readonly file: string;
  readonly owner: PluginSkill;
  readonly skills: readonly PluginSkill[];
}

/** Reports a link target that resolves into the files of a skill other than the document's own. */
const reachedBy =
  ({ files, file, owner, skills }: Source) =>
  (target: string): Option.Option<Problem> => {
    const resolved = files.resolve(file, PARENT, target);
    const reached = Arr.findFirst(skills, insideSkill(resolved));
    return pipe(
      reached,
      Option.filter((skill) => skill.name !== owner.name),
      Option.map((skill) => problem(file, message(target, skill))),
    );
  };

/** Findings for the links of one document of a skill. */
const linkProblems = Effect.fn("linkProblems")(function* linkProblems(
  file: string,
  owner: PluginSkill,
  skills: readonly PluginSkill[],
) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(file);
  const reached = reachedBy({ files, file, owner, skills });
  return pipe(
    text,
    Option.getOrElse(() => ""),
    targetsOf,
    Arr.flatMap((target) => Option.toArray(reached(target))),
  );
});

/** Findings for the links of every Markdown document of one skill. */
const skillFileProblems = Effect.fn("skillFileProblems")(function* skillFileProblems(
  owner: PluginSkill,
  skills: readonly PluginSkill[],
) {
  const markdown = pipe(owner.files, Arr.filter(Str.endsWith(MARKDOWN)));
  const found = yield* Effect.forEach(markdown, (file) => linkProblems(file, owner, skills), {
    concurrency: CONCURRENCY,
  });
  return Arr.flatten(found);
});

/**
 * Findings for every link from a skill's documents into the files of another skill, since a skill
 * should be reached through its own SKILL.md.
 * @internal
 */
export const skillLinkProblems = Effect.fn("skillLinkProblems")(function* skillLinkProblems(
  skills: readonly PluginSkill[],
) {
  const found = yield* Effect.forEach(skills, (owner) => skillFileProblems(owner, skills), {
    concurrency: CONCURRENCY,
  });
  return Arr.flatten(found);
});
