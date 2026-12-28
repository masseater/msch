import { readGfm } from "@r_masseater/msch-workspace/gfm-markdown";
import type { pluginsIn } from "@r_masseater/msch-workspace/workspace";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Predicate, String as Str, pipe } from "effect";

type PluginSkill = Effect.Success<ReturnType<typeof pluginsIn>>[number]["skills"][number];

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.skill-links.rule */
const RULE: RuleName = "skill-reference";
/** @hime5 msch.skill-links.markdown */
const MARKDOWN = ".md";
/** @hime5 msch.skill-links.concurrency */
const CONCURRENCY = 16;
/** @hime5 msch.skill-links.parent */
const PARENT = "..";
/** @hime5 msch.skill-links.separator */
const SEPARATOR = "/";
/** @hime5 msch.skill-links.fragment */
const FRAGMENT = "#";

/** @hime5 msch.skill-links.problem */
const problem = problemInFile(RULE);

const targetOf = (destination: string): Option.Option<string> => {
  const withoutFragment = Arr.headNonEmpty(Str.split(FRAGMENT)(destination));
  if (Str.isEmpty(withoutFragment) || URL.canParse(withoutFragment)) {
    return Option.none();
  }
  return Option.some(withoutFragment);
};

/** @internal */
export const destinationsIn = (node: unknown): readonly string[] => {
  if (!Predicate.isReadonlyObject(node)) {
    return [];
  }
  let nested: readonly string[] = [];
  if (Arr.isArray(node["children"])) {
    nested = pipe(node["children"], Arr.flatMap(destinationsIn));
  }
  if (
    (node["type"] === "link" || node["type"] === "image" || node["type"] === "definition") &&
    Predicate.isString(node["url"])
  ) {
    return [node["url"], ...nested];
  }
  return nested;
};

const insideSkill =
  (resolved: string) =>
  (skill: PluginSkill): boolean =>
    Str.startsWith(`${skill.directory}${SEPARATOR}`)(resolved);

const message = (target: string, skill: PluginSkill): string =>
  `links ${target}, a file of the skill ${skill.name}. Point to another skill as <skill:${skill.plugin}#${skill.name}> and let that skill's own document route the reader.`;

/** @hime5 msch.skill-links.source */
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

const linkProblems = Effect.fn(function* linkProblems(
  file: string,
  owner: PluginSkill,
  skills: readonly PluginSkill[],
) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(file);
  if (Option.isNone(text)) {
    return [];
  }
  const reached = reachedBy({ files, file, owner, skills });
  return pipe(
    destinationsIn(readGfm(text.value)),
    Arr.map(targetOf),
    Arr.getSomes,
    Arr.flatMap((target) => Option.toArray(reached(target))),
  );
});

const skillFileProblems = Effect.fn(function* skillFileProblems(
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
export const skillLinkProblems = Effect.fn(function* skillLinkProblems(
  skills: readonly PluginSkill[],
) {
  const found = yield* Effect.forEach(skills, (owner) => skillFileProblems(owner, skills), {
    concurrency: CONCURRENCY,
  });
  return Arr.flatten(found);
});
