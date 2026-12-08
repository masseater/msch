import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, HashSet, Option, String as Str, pipe } from "effect";

import { workspaceDirectories } from "#/shared/workspace/index.ts";

/** @hime5 msch.nested-docs.rule Finding name for agent docs or READMEs placed below the root outside a workspace directory. */
const RULE: RuleName = "nested-docs";

/** @hime5 msch.nested-docs.separator Path delimiter whose presence in a repository-relative path marks a file as living below the root. */
const SEPARATOR = "/";

/** @hime5 msch.nested-docs.read-concurrency How many nested files are inspected at once, so large repositories are checked quickly without unbounded parallelism. */
const READ_CONCURRENCY = 64;

/** @hime5 msch.nested-docs.agent-docs Matches AGENTS and CLAUDE markdown file names, including suffixed variants, case-insensitively. */
const AGENT_DOCS = /^(?:AGENTS|CLAUDE)(?:\.[^/]+)?\.md$/iu;

/** @hime5 msch.nested-docs.workspace-agent-doc The only agent instructions file a workspace may hold beside its package.json. */
const WORKSPACE_AGENT_DOC = "AGENTS.md";

/** @hime5 msch.nested-docs.readme Matches readme file names with any extension, case-insensitively, so they can be limited to workspaces. */
const README = /^README(?:\.[^/]+)?$/iu;

/** @hime5 msch.nested-docs.manifest File a missing-AGENTS.md finding points at, since it marks the directory as a workspace. */
const MANIFEST = "package.json";

/** @hime5 msch.nested-docs.missing-rule Finding name for a workspace that lacks its own AGENTS.md. */
const MISSING_RULE: RuleName = "workspace-agents-md";

const isNested = (name: string): boolean => Str.includes(SEPARATOR)(name);

const problemFor = problemInFile(RULE);

/** @hime5 msch.nested-docs.workspace-agent-docs-message Explanation appended to the file name when agent instructions sit somewhere other than the root or a workspace's AGENTS.md. */
const WORKSPACE_AGENT_DOCS_MESSAGE =
  "belongs only at the repository root or as AGENTS.md directly in a workspace, the directory that holds its package.json. Move what agents need there and delete this file.";

/** @hime5 msch.nested-docs.missing-message Explanation reported on a workspace manifest whose directory has no AGENTS.md. */
const MISSING_MESSAGE =
  "has no AGENTS.md next to it. Every workspace describes what it is for and the rules that apply only there in its own AGENTS.md.";

/** @hime5 msch.nested-docs.readme-message Explanation appended to a readme found below the root outside any workspace. */
const README_MESSAGE =
  "is allowed below the root only in a workspace, the directory that holds its package.json. Move it into the workspace it describes.";

interface Allowed {
  readonly workspaces: HashSet.HashSet<string>;
}

interface NestedDoc {
  readonly file: string;
  readonly base: string;
  readonly directory: string;
}

const agentDocProblem = (
  { file, base, directory }: NestedDoc,
  allowed: Allowed,
): Option.Option<Problem> => {
  if (base === WORKSPACE_AGENT_DOC && HashSet.has(allowed.workspaces, directory)) {
    return Option.none<Problem>();
  }
  return Option.some(problemFor(file, `${base} ${WORKSPACE_AGENT_DOCS_MESSAGE}`));
};

const readmeProblem = (
  { file, base, directory }: NestedDoc,
  allowed: Allowed,
): Option.Option<Problem> => {
  if (!README.test(base) || HashSet.has(allowed.workspaces, directory)) {
    return Option.none<Problem>();
  }
  return Option.some(problemFor(file, `${base} ${README_MESSAGE}`));
};

interface Workspaces {
  readonly directories: readonly string[];
  readonly present: HashSet.HashSet<string>;
  readonly join: (...parts: readonly string[]) => string;
}

const missingProblems = ({ directories, present, join }: Workspaces): readonly Problem[] =>
  pipe(
    directories,
    Arr.filter((directory) => !HashSet.has(present, join(directory, WORKSPACE_AGENT_DOC))),
    Arr.map((directory) => problemInFile(MISSING_RULE)(join(directory, MANIFEST), MISSING_MESSAGE)),
  );

const problemIn = Effect.fn("problemIn")(function* problemIn(
  root: string,
  allowed: Allowed,
  name: string,
) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, name);
  const doc: NestedDoc = { file, base: files.basename(name), directory: files.dirname(file) };
  if (AGENT_DOCS.test(doc.base)) {
    return agentDocProblem(doc, allowed);
  }
  return readmeProblem(doc, allowed);
});

/** @internal */
export const checkNestedDocs = Effect.fn("checkNestedDocs")(function* checkNestedDocs(
  root: string,
) {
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
