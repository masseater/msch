import { AGENTS_FILE, PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import type { problemsInFiles } from "@r_masseater/msch-workspace/scanned-files";
import { workspaceDirectories } from "@r_masseater/msch-workspace/workspace";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, HashSet, Option, String as Str, pipe } from "effect";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.nested-docs.rule */
const RULE: RuleName = "nested-docs";

/** @hime5 msch.nested-docs.separator */
const SEPARATOR = "/";

/** @hime5 msch.nested-docs.read-concurrency */
const READ_CONCURRENCY = 64;

/** @hime5 msch.nested-docs.missing-rule */
const MISSING_RULE: RuleName = "workspace-agents-md";

/** @hime5 msch.nested-docs.start */
const START = 0;

/** @hime5 msch.nested-docs.markdown-extension */
const MARKDOWN_EXTENSION = ".md";

const isAgentDoc = (base: string): boolean => {
  const lower = Str.toLowerCase(base);
  if (!Str.endsWith(MARKDOWN_EXTENSION)(lower)) {
    return false;
  }
  const stem = Str.slice(START, -MARKDOWN_EXTENSION.length)(lower);
  return (
    stem === "agents" ||
    stem === "claude" ||
    Str.startsWith("agents.")(stem) ||
    Str.startsWith("claude.")(stem)
  );
};

const isReadme = (base: string): boolean => {
  const lower = Str.toLowerCase(base);
  return lower === "readme" || Str.startsWith("readme.")(lower);
};

const isNested = (name: string): boolean => Str.includes(SEPARATOR)(name);

const problemFor = problemInFile(RULE);

/** @hime5 msch.nested-docs.workspace-agent-docs-message */
const WORKSPACE_AGENT_DOCS_MESSAGE =
  "belongs only at the repository root or as AGENTS.md directly in a workspace, the directory that holds its package.json. Move what agents need there and delete this file.";

/** @hime5 msch.nested-docs.missing-message */
const MISSING_MESSAGE =
  "has no AGENTS.md next to it. Every workspace describes what it is for and the rules that apply only there in its own AGENTS.md.";

/** @hime5 msch.nested-docs.readme-message */
const README_MESSAGE =
  "is allowed below the root only in a workspace, the directory that holds its package.json. Move it into the workspace it describes.";

/** @hime5 msch.nested-docs.allowed */
interface Allowed {
  readonly workspaces: HashSet.HashSet<string>;
}

/** @hime5 msch.nested-docs.nested-doc */
type NestedDoc = Pick<Parameters<Parameters<typeof problemsInFiles>[2]>[0], "file"> & {
  readonly base: string;
  readonly directory: string;
};

const agentDocProblem = (
  { file, base, directory }: NestedDoc,
  allowed: Allowed,
): Option.Option<Problem> => {
  if (base === AGENTS_FILE && HashSet.has(allowed.workspaces, directory)) {
    return Option.none<Problem>();
  }
  return Option.some(problemFor(file, `${base} ${WORKSPACE_AGENT_DOCS_MESSAGE}`));
};

const readmeProblem = (
  { file, base, directory }: NestedDoc,
  allowed: Allowed,
): Option.Option<Problem> => {
  if (!isReadme(base) || HashSet.has(allowed.workspaces, directory)) {
    return Option.none<Problem>();
  }
  return Option.some(problemFor(file, `${base} ${README_MESSAGE}`));
};

/** @hime5 msch.nested-docs.workspaces */
interface Workspaces {
  readonly directories: readonly string[];
  readonly present: HashSet.HashSet<string>;
  readonly join: (...parts: readonly string[]) => string;
}

const missingProblems = ({ directories, present, join }: Workspaces): readonly Problem[] =>
  pipe(
    directories,
    Arr.filter((directory) => !HashSet.has(present, join(directory, AGENTS_FILE))),
    Arr.map((directory) =>
      problemInFile(MISSING_RULE)(join(directory, PACKAGE_JSON_FILE), MISSING_MESSAGE),
    ),
  );

const problemIn = Effect.fn(function* problemIn(root: string, allowed: Allowed, name: string) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, name);
  const doc: NestedDoc = { file, base: files.basename(name), directory: files.dirname(file) };
  if (isAgentDoc(doc.base)) {
    return agentDocProblem(doc, allowed);
  }
  return readmeProblem(doc, allowed);
});

/** @internal */
export const checkNestedDocs = Effect.fn(function* checkNestedDocs(root: string) {
  const files = yield* RepositoryFiles;
  const names = yield* files.ownedFiles(root);
  const nested = pipe(names, Arr.filter(isNested));
  const directories = yield* workspaceDirectories(root);
  const allowed: Allowed = {
    workspaces: pipe(
      directories,
      Arr.map((directory) => files.join(root, directory)),
      HashSet.fromIterable,
    ),
  };
  const found = yield* Effect.forEach(nested, (name) => problemIn(root, allowed, name), {
    concurrency: READ_CONCURRENCY,
  });
  const missing = missingProblems({
    directories: pipe(
      directories,
      Arr.map((directory) => files.join(root, directory)),
    ),
    present: pipe(
      names,
      Arr.map((name) => files.join(root, name)),
      HashSet.fromIterable,
    ),
    join: files.join,
  });
  return [...Arr.getSomes(found), ...missing];
});
