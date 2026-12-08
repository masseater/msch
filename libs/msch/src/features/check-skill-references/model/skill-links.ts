import { groupOf } from "@r_masseater/node-repo/text";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import type { PluginSkill } from "#/shared/workspace/index.ts";

/** @hime5 msch.skill-links.rule Rule that a link into another skill's files is reported under. */
const RULE: RuleName = "skill-reference";
/** @hime5 msch.skill-links.markdown Extension of the skill documents whose links are read. */
const MARKDOWN = ".md";
/** @hime5 msch.skill-links.concurrency How many skills and documents are read at once. */
const CONCURRENCY = 16;
/** @hime5 msch.skill-links.parent Path step from a document to its folder, so a link resolves against the folder. */
const PARENT = "..";
/** @hime5 msch.skill-links.separator Separator between a skill folder and the files inside it. */
const SEPARATOR = "/";
/** @hime5 msch.skill-links.link Matches a Markdown link and captures its target without the fragment. */
const LINK = /\]\((?<target>[^)\s#]+)(?:#[^)\s]*)?\)/gu;
/** @hime5 msch.skill-links.scheme Matches a link target with a URL scheme, which points outside the repository. */
const SCHEME = /^[a-z][a-z0-9+.-]*:/iu;

/** @hime5 msch.skill-links.problem Builds a finding of this rule in a given file. */
const problem = problemInFile(RULE);

const targetsOf = (text: string): readonly string[] =>
  pipe(
    Arr.fromIterable(Str.matchAll(LINK)(text)),
    Arr.flatMap((found) => Option.toArray(groupOf("target")(found))),
    Arr.filter((target) => !SCHEME.test(target)),
  );

const insideSkill =
  (resolved: string) =>
  (skill: PluginSkill): boolean =>
    Str.startsWith(`${skill.directory}${SEPARATOR}`)(resolved);

const message = (target: string, skill: PluginSkill): string =>
  `links ${target}, a file of the skill ${skill.name}. Point to another skill as <skill:${skill.plugin}#${skill.name}> and let that skill's own document route the reader.`;

interface Source {
  readonly files: typeof RepositoryFiles.Service;
  readonly file: string;
  readonly owner: PluginSkill;
  readonly skills: readonly PluginSkill[];
}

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

/** @internal */
export const skillLinkProblems = Effect.fn("skillLinkProblems")(function* skillLinkProblems(
  skills: readonly PluginSkill[],
) {
  const found = yield* Effect.forEach(skills, (owner) => skillFileProblems(owner, skills), {
    concurrency: CONCURRENCY,
  });
  return Arr.flatten(found);
});
