import { groupOf } from "@r_masseater/node-repo/text";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { problemInFile } from "#/shared/lib/problem.ts";
import type { Problem, RuleName } from "#/shared/lib/problem.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";
import type { PluginSkill } from "#/shared/workspace/index.ts";

const RULE: RuleName = "skill-reference";
const MARKDOWN = ".md";
const CONCURRENCY = 16;
const PARENT = "..";
const SEPARATOR = "/";
const LINK = /\]\((?<target>[^)\s#]+)(?:#[^)\s]*)?\)/gu;
const SCHEME = /^[a-z][a-z0-9+.-]*:/iu;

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

export const skillLinkProblems = Effect.fn("skillLinkProblems")(function* skillLinkProblems(
  skills: readonly PluginSkill[],
) {
  const found = yield* Effect.forEach(skills, (owner) => skillFileProblems(owner, skills), {
    concurrency: CONCURRENCY,
  });
  return Arr.flatten(found);
});
