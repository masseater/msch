import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, HashSet, Option, String as Str, pipe } from "effect";

import { workspaceDirectories } from "#/shared/workspace/index.ts";

/**
 * Finding name for agent docs or READMEs placed below the root outside a workspace directory.
 * @hime5 msch.nested-docs.rule
 */
const RULE: RuleName = "nested-docs";

/**
 * Path delimiter whose presence in a repository-relative path marks a file as living below the
 * root.
 * @hime5 msch.nested-docs.separator
 */
const SEPARATOR = "/";

/**
 * How many nested files are inspected at once, so large repositories are checked quickly without
 * unbounded parallelism.
 * @hime5 msch.nested-docs.read-concurrency
 */
const READ_CONCURRENCY = 64;

/**
 * Matches AGENTS and CLAUDE markdown file names, including suffixed variants, case-insensitively.
 * @hime5 msch.nested-docs.agent-docs
 */
const AGENT_DOCS = /^(?:AGENTS|CLAUDE)(?:\.[^/]+)?\.md$/iu;

/**
 * The only agent instructions file a workspace may hold beside its package.json.
 * @hime5 msch.nested-docs.workspace-agent-doc
 */
const WORKSPACE_AGENT_DOC = "AGENTS.md";

/**
 * Matches readme file names with any extension, case-insensitively, so they can be limited to
 * workspaces.
 * @hime5 msch.nested-docs.readme
 */
const README = /^README(?:\.[^/]+)?$/iu;

/**
 * File a missing-AGENTS.md finding points at, since it marks the directory as a workspace.
 * @hime5 msch.nested-docs.manifest
 */
const MANIFEST = "package.json";

/**
 * Finding name for a workspace that lacks its own AGENTS.md.
 * @hime5 msch.nested-docs.missing-rule
 */
const MISSING_RULE: RuleName = "workspace-agents-md";

/** Tells whether a repository-relative path sits in a subdirectory rather than at the root. */
const isNested = (name: string): boolean => Str.includes(SEPARATOR)(name);

/** Builds a whole-file finding under the nested-docs check. */
const problemFor = problemInFile(RULE);

/**
 * Explanation appended to the file name when agent instructions sit somewhere other than the root
 * or a workspace's AGENTS.md.
 * @hime5 msch.nested-docs.workspace-agent-docs-message
 */
const WORKSPACE_AGENT_DOCS_MESSAGE =
  "belongs only at the repository root or as AGENTS.md directly in a workspace, the directory that holds its package.json. Move what agents need there and delete this file.";

/**
 * Explanation reported on a workspace manifest whose directory has no AGENTS.md.
 * @hime5 msch.nested-docs.missing-message
 */
const MISSING_MESSAGE =
  "has no AGENTS.md next to it. Every workspace describes what it is for and the rules that apply only there in its own AGENTS.md.";

/**
 * Explanation appended to a readme found below the root outside any workspace.
 * @hime5 msch.nested-docs.readme-message
 */
const README_MESSAGE =
  "is allowed below the root only in a workspace, the directory that holds its package.json. Move it into the workspace it describes.";

/** Absolute workspace directories where a nested AGENTS.md or README is permitted. */
interface Allowed {
  readonly workspaces: HashSet.HashSet<string>;
}

/**
 * A file below the root split into its full path, base name and containing directory for placement
 * checks.
 */
interface NestedDoc {
  readonly file: string;
  readonly base: string;
  readonly directory: string;
}

/**
 * Reports an agent instructions file unless it is exactly AGENTS.md directly inside a workspace.
 */
const agentDocProblem = (
  { file, base, directory }: NestedDoc,
  allowed: Allowed,
): Option.Option<Problem> => {
  if (base === WORKSPACE_AGENT_DOC && HashSet.has(allowed.workspaces, directory)) {
    return Option.none<Problem>();
  }
  return Option.some(problemFor(file, `${base} ${WORKSPACE_AGENT_DOCS_MESSAGE}`));
};

/**
 * Reports a readme that lies outside every workspace directory, ignoring files that are not
 * readmes.
 */
const readmeProblem = (
  { file, base, directory }: NestedDoc,
  allowed: Allowed,
): Option.Option<Problem> => {
  if (!README.test(base) || HashSet.has(allowed.workspaces, directory)) {
    return Option.none<Problem>();
  }
  return Option.some(problemFor(file, `${base} ${README_MESSAGE}`));
};

/**
 * Input for finding workspaces without AGENTS.md: their directories, the set of files present, and
 * a path joiner.
 */
interface Workspaces {
  readonly directories: readonly string[];
  readonly present: HashSet.HashSet<string>;
  readonly join: (...parts: readonly string[]) => string;
}

/** Lists a finding on the package.json of every workspace that has no AGENTS.md beside it. */
const missingProblems = ({ directories, present, join }: Workspaces): readonly Problem[] =>
  pipe(
    directories,
    Arr.filter((directory) => !HashSet.has(present, join(directory, WORKSPACE_AGENT_DOC))),
    Arr.map((directory) => problemInFile(MISSING_RULE)(join(directory, MANIFEST), MISSING_MESSAGE)),
  );

/** Checks one nested file, routing agent docs and readmes to their own placement rule. */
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

/**
 * Collects misplaced agent docs and readmes below the root and workspaces missing an AGENTS.md.
 * @internal
 */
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
