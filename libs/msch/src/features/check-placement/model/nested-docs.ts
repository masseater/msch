import { resolvedViteConfig as resolvedConfig } from "@r_masseater/masseater-utils/vite-config";
import { Array as Arr, Effect, HashSet, Option, Schema, String as Str, pipe } from "effect";

import { workspaceDirectories } from "#/entities/workspace/index.ts";
import { problemInFile } from "#/shared/lib/problem.ts";
import type { Problem, RuleName } from "#/shared/lib/problem.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";

const RULE: RuleName = "nested-docs";
const CONFIG_FILE = "vite.config.ts";
const SEPARATOR = "/";
const READ_CONCURRENCY = 64;
const AGENT_DOCS = /^(?:AGENTS|CLAUDE)(?:\.[^/]+)?\.md$/iu;
const WORKSPACE_AGENT_DOC = "AGENTS.md";
const README = /^README(?:\.[^/]+)?$/iu;
const MANIFEST = "package.json";
const MISSING_RULE: RuleName = "workspace-agents-md";

const RootConfig = Schema.Struct({
  msch: Schema.Struct({ workspaceAgentsMd: Schema.Literal(true) }),
});

const taggedError = Schema.TaggedError;

class RootConfigUnreadable extends taggedError<
  RootConfigUnreadable,
  { readonly brand: unique symbol }
>()("RootConfigUnreadable", { file: Schema.String }) {}

const isNested = (name: string): boolean => Str.includes(SEPARATOR)(name);

const problemFor = problemInFile(RULE);

const AGENT_DOCS_MESSAGE =
  "belongs only at the repository root. Move what agents need into the root AGENTS.md and delete this file.";
const WORKSPACE_AGENT_DOCS_MESSAGE =
  "belongs only at the repository root or as AGENTS.md directly in a workspace, the directory that holds its package.json. Move what agents need there and delete this file.";
const MISSING_MESSAGE =
  "has no AGENTS.md next to it. This repository sets msch.workspaceAgentsMd, so every workspace describes what it is for and the rules that apply only there in its own AGENTS.md.";
const README_MESSAGE =
  "is allowed below the root only in a workspace, the directory that holds its package.json. Move it into the workspace it describes.";

interface Allowed {
  readonly workspaces: HashSet.HashSet<string>;
  readonly workspaceAgentDocs: boolean;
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
  if (!allowed.workspaceAgentDocs) {
    return Option.some(problemFor(file, `${base} ${AGENT_DOCS_MESSAGE}`));
  }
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
  readonly required: boolean;
  readonly directories: readonly string[];
  readonly present: HashSet.HashSet<string>;
  readonly join: (...parts: readonly string[]) => string;
}

const missingProblems = ({
  required,
  directories,
  present,
  join,
}: Workspaces): readonly Problem[] =>
  pipe(
    directories,
    Arr.filter(
      (directory) => required && !HashSet.has(present, join(directory, WORKSPACE_AGENT_DOC)),
    ),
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

const allowsWorkspaceAgentDocs = Effect.fn("allowsWorkspaceAgentDocs")(
  function* allowsWorkspaceAgentDocs(root: string) {
    const files = yield* RepositoryFiles;
    const file = files.join(root, CONFIG_FILE);
    const exists = yield* files.exists(file);
    if (!exists) {
      return false;
    }
    const config = yield* Effect.tryPromise({
      try: () => resolvedConfig(file),
      catch: () => RootConfigUnreadable.make({ file }),
    }).pipe(Effect.option);
    return pipe(config, Option.flatMap(Schema.decodeUnknownOption(RootConfig)), Option.isSome);
  },
);

/** @internal */
export const checkNestedDocs = Effect.fn("checkNestedDocs")(function* checkNestedDocs(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const names = yield* files.ownedFiles(root);
  const nested = pipe(names, Arr.filter(isNested));
  const workspaceAgentDocs = yield* allowsWorkspaceAgentDocs(root);
  const directories = yield* workspaceDirectories(root);
  const allowed: Allowed = {
    workspaces: pipe(
      directories,
      Arr.map((directory) => files.join(root, directory)),
      HashSet.fromIterable,
    ),
    workspaceAgentDocs,
  };
  const found = yield* Effect.forEach(nested, (name) => problemIn(root, allowed, name), {
    concurrency: READ_CONCURRENCY,
  });
  const missing = missingProblems({
    required: workspaceAgentDocs,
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
