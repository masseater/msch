import { baseName } from "@r_masseater/quinvaro";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Order, Predicate, pipe } from "effect";

import { splitFrontmatter } from "#/frontmatter.ts";
import { isIndexSkill } from "#/index-skill.ts";

import type { InstalledPlugin } from "./installed-plugins.ts";

/** @hime5 msch.context.agent-doc-pattern */
const AGENT_DOC_FILES = new Set(["AGENTS.md", "CLAUDE.md"]);

/** @hime5 msch.context.installed-skills-dir */
const INSTALLED_SKILLS = ".agents/skills";

/** @hime5 msch.context.plugin-skills-dir */
const PLUGIN_SKILLS = "skills";

/** @hime5 msch.context.skill-file */
const SKILL_FILE = "SKILL.md";

const isAgentDoc = (name: string): boolean => AGENT_DOC_FILES.has(baseName(name));

const isSkillDoc = (name: string): boolean => baseName(name) === SKILL_FILE;

/** @hime5 msch.context.read-concurrency */
const READ_CONCURRENCY = 16;

/**
 * @hime5 msch.context.document
 * @internal
 */
export interface Document {
  readonly name: string;
  readonly text: string;
}

/**
 * @hime5 msch.context.skill-summary
 * @internal
 */
export interface SkillSummary {
  readonly name: string;
  readonly description: string;
  readonly index: boolean;
}

/**
 * @hime5 msch.context.repository-context
 * @internal
 */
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
        index: isIndexSkill(name),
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

const indexSkillsOf = (
  documents: readonly Document[],
  skills: readonly SkillSummary[],
): readonly Document[] =>
  pipe(
    Arr.zip(documents, skills),
    Arr.filter(([, { index }]) => index),
    Arr.map(([document]) => document),
  );

const installedIndexSkill = ({
  name,
  directory,
}: InstalledPlugin): Effect.Effect<Option.Option<Document>, never, RepositoryFiles> =>
  Effect.gen(function* reading() {
    const files = yield* RepositoryFiles;
    const file = files.join(directory, PLUGIN_SKILLS, name, SKILL_FILE);
    const text = yield* files.readFile(file);
    return pipe(
      text,
      Option.map((found): Document => ({ name: file, text: found })),
    );
  });

const ownOrInstalled = (
  own: readonly Document[],
  plugins: readonly InstalledPlugin[],
): Effect.Effect<readonly Document[], never, RepositoryFiles> => {
  if (Arr.isReadonlyArrayNonEmpty(own)) {
    return Effect.succeed(own);
  }
  return Effect.forEach(plugins, installedIndexSkill, { concurrency: READ_CONCURRENCY }).pipe(
    Effect.map(Arr.getSomes),
  );
};

/** @internal */
export const repositoryContext = Effect.fn(function* gathering(
  root: string,
  plugins: readonly InstalledPlugin[],
): Effect.fn.Return<RepositoryContext, never, RepositoryFiles> {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const installed = yield* installedSkills(root);
  const skillNames = pipe(
    listed,
    Arr.filter(isSkillDoc),
    Arr.appendAll(installed),
    Arr.dedupe,
    Arr.sortBy(Order.String),
  );
  const skillDocuments = yield* readAll(root, skillNames);
  const agentDocs = yield* readAll(root, pipe(listed, Arr.filter(isAgentDoc)));
  const skills = pipe(skillDocuments, Arr.map(summaryOf));
  const indexSkills = yield* ownOrInstalled(indexSkillsOf(skillDocuments, skills), plugins);
  return { agentDocs, indexSkills, skills, history: yield* files.history(root) };
});
