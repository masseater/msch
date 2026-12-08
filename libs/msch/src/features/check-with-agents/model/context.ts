import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Order, Predicate, pipe } from "effect";

import { splitFrontmatter } from "#/shared/lib/frontmatter.ts";
import { INDEX_SKILL } from "#/shared/lib/index-skill.ts";

/** @hime5 msch.context.agent-doc-pattern Matches agent instruction files at any depth, AGENTS.md or CLAUDE.md. */
const AGENT_DOC = /(?:^|\/)(?:AGENTS|CLAUDE)\.md$/u;

/** @hime5 msch.context.skill-pattern Matches skill definition files at any depth of the repository. */
const SKILL = /(?:^|\/)SKILL\.md$/u;

/** @hime5 msch.context.installed-skills-dir Directory where installed external skills live, outside the tracked files. */
const INSTALLED_SKILLS = ".agents/skills";

/** @hime5 msch.context.skill-file File inside each installed skill directory that holds its definition. */
const SKILL_FILE = "SKILL.md";

/** @hime5 msch.context.read-concurrency How many repository documents are read at once while building agent context. */
const READ_CONCURRENCY = 16;

/** @internal */
export interface Document {
  readonly name: string;
  readonly text: string;
}

/** @internal */
export interface SkillSummary {
  readonly name: string;
  readonly description: string;
  readonly index: boolean;
}

/** @internal */
export interface RepositoryContext {
  readonly agentDocs: readonly Document[];
  readonly indexSkills: readonly Document[];
  readonly skills: readonly SkillSummary[];
  readonly history: string;
}

const installedSkills = (root: string): Effect.Effect<readonly string[], never, RepositoryFiles> =>
  Effect.gen(function* listing() {
    const files = yield* RepositoryFiles;
    const names = yield* files.readDirectory(files.join(root, INSTALLED_SKILLS));
    return pipe(
      names,
      Arr.map((name) => `${INSTALLED_SKILLS}/${name}/${SKILL_FILE}`),
    );
  });

const readDocument =
  (root: string) =>
  (name: string): Effect.Effect<Option.Option<Document>, never, RepositoryFiles> =>
    Effect.gen(function* reading() {
      const files = yield* RepositoryFiles;
      const text = yield* files.readFile(files.join(root, name));
      return pipe(
        text,
        Option.map((found): Document => ({ name, text: found })),
      );
    });

const descriptionOf = (fields: Readonly<Record<string, unknown>>): string =>
  pipe(
    Option.fromUndefinedOr(fields["description"]),
    Option.filter(Predicate.isString),
    Option.getOrElse(() => ""),
  );

const summaryOf = ({ name, text }: Document): SkillSummary =>
  pipe(
    splitFrontmatter(text),
    Option.match({
      onNone: () => ({ name, description: "", index: false }),
      onSome: (frontmatter) => ({
        name,
        description: descriptionOf(frontmatter.fields),
        index: INDEX_SKILL.test(name),
      }),
    }),
  );

const readAll = (
  root: string,
  names: readonly string[],
): Effect.Effect<readonly Document[], never, RepositoryFiles> =>
  Effect.forEach(names, readDocument(root), { concurrency: READ_CONCURRENCY }).pipe(
    Effect.map(Arr.getSomes),
  );

const matching =
  (pattern: RegExp) =>
  (names: readonly string[]): readonly string[] =>
    pipe(
      names,
      Arr.filter((name) => pattern.test(name)),
    );

const indexSkillsOf = (
  documents: readonly Document[],
  skills: readonly SkillSummary[],
): readonly Document[] =>
  pipe(
    Arr.zip(documents, skills),
    Arr.filter(([, { index }]) => index),
    Arr.map(([document]) => document),
  );

/** @internal */
export const repositoryContext = Effect.fn("repositoryContext")(function* gathering(root: string) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const installed = yield* installedSkills(root);
  const skillNames = pipe(
    matching(SKILL)(listed),
    Arr.appendAll(installed),
    Arr.dedupe,
    Arr.sortBy(Order.String),
  );
  const skillDocuments = yield* readAll(root, skillNames);
  const agentDocs = yield* readAll(root, matching(AGENT_DOC)(listed));
  const skills = pipe(skillDocuments, Arr.map(summaryOf));
  const history = yield* files.history(root);
  const context: RepositoryContext = {
    agentDocs,
    indexSkills: indexSkillsOf(skillDocuments, skills),
    skills,
    history,
  };
  return context;
});
