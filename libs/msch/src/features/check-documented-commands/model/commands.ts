import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, String as Str, pipe } from "effect";

import { positionOf } from "#/shared/lib/text-position.ts";

import { GivenTaskGraph, listedTasks } from "./task-graph.ts";
import type { TaskGraph } from "./task-graph.ts";

/**
 * Rule reported when a documented vp run command names a task that does not exist where it runs.
 * @hime5 msch.commands.rule
 */
const RULE: RuleName = "documented-commands";

/**
 * Patterns of the agent instruction files whose commands are checked.
 * @hime5 msch.commands.documents
 */
const DOCUMENTS = ["*AGENTS.md", "*CLAUDE.md"];

/**
 * Exact file names of agent instruction files, to drop other files the patterns match.
 * @hime5 msch.commands.document-names
 */
const DOCUMENT_NAMES: ReadonlySet<string> = new Set(["AGENTS.md", "CLAUDE.md"]);

/**
 * Finds vp run commands written as inline code and captures their arguments.
 * @hime5 msch.commands.command
 */
const COMMAND = /`vp run (?<args>[^`]+)`/gu;

/**
 * Opening of an inline vp run command, used to skip documents that have none.
 * @hime5 msch.commands.command-start
 */
const COMMAND_START = "`vp run ";

/**
 * Capture group holding the arguments of a documented command.
 * @hime5 msch.commands.args
 */
const ARGS = "args";

/**
 * Characters that mark a command as a template rather than a real invocation.
 * @hime5 msch.commands.placeholder
 */
const PLACEHOLDER = /[<>*{}$]/u;

/**
 * Splits command arguments into tokens.
 * @hime5 msch.commands.whitespace
 */
const WHITESPACE = /\s+/u;

/**
 * Directory of the workspace root in the task graph.
 * @hime5 msch.commands.root
 */
const ROOT = ".";

/**
 * Path separator used to walk up from a document to its package.
 * @hime5 msch.commands.separator
 */
const SEPARATOR = "/";

/**
 * Token after which arguments go to the task instead of vp.
 * @hime5 msch.commands.end-of-options
 */
const END_OF_OPTIONS = "--";

/**
 * Prefix of an option token.
 * @hime5 msch.commands.flag
 */
const FLAG = "-";

/**
 * Separates a package from its task in a qualified task name.
 * @hime5 msch.commands.task-separator
 */
const TASK_SEPARATOR = "#";

/**
 * Prefix of a filter written as a relative directory.
 * @hime5 msch.commands.local-prefix
 */
const LOCAL_PREFIX = "./";

/**
 * Options whose next token selects the package a task runs in.
 * @hime5 msch.commands.filter-flags
 */
const FILTER_FLAGS: ReadonlySet<string> = new Set(["--filter", "-F"]);

/**
 * Option form that selects the package in the same token.
 * @hime5 msch.commands.filter-assignment
 */
const FILTER_ASSIGNMENT = "--filter=";

/**
 * Options that run a task in every package that has it.
 * @hime5 msch.commands.recursive-flags
 */
const RECURSIVE_FLAGS: ReadonlySet<string> = new Set(["-r", "--recursive"]);

/**
 * Options that run a task at the workspace root.
 * @hime5 msch.commands.root-flags
 */
const ROOT_FLAGS: ReadonlySet<string> = new Set(["-w", "--workspace-root"]);

/**
 * Step to the token after a filter option, and the first line and column of a fallback finding.
 * @hime5 msch.commands.one
 */
const ONE = 1;

/**
 * Index of the whole match, and the offset used when a match carries no position.
 * @hime5 msch.commands.start
 */
const START = 0;

/**
 * Where a documented command looks for its task: the document's package, the root, every package or
 * a named one.
 */
type Scope =
  | { readonly kind: "here" }
  | { readonly kind: "root" }
  | { readonly kind: "anywhere" }
  | { readonly kind: "package"; readonly name: string };

/** Task a documented command runs and where it looks for it. */
interface Invocation {
  readonly task: string;
  readonly scope: Scope;
}

/** Agent instruction file with its text. */
interface Document {
  readonly file: string;
  readonly text: string;
}

/** Splits command arguments into tokens up to the end of vp's own options. */
const optionsOf = (args: string): readonly string[] =>
  pipe(
    Str.split(Str.trim(args), WHITESPACE),
    Arr.takeWhile((token) => token !== END_OF_OPTIONS),
  );

/** Reads the package a filter option selects, in either the separate or the assigned form. */
const filterOf = (tokens: readonly string[]): Option.Option<string> =>
  pipe(
    tokens,
    Arr.findFirstIndex((token) => FILTER_FLAGS.has(token)),
    Option.flatMap((index) => Arr.get(tokens, index + ONE)),
    Option.orElse(() =>
      pipe(
        tokens,
        Arr.findFirst(Str.startsWith(FILTER_ASSIGNMENT)),
        Option.map(Str.slice(FILTER_ASSIGNMENT.length)),
      ),
    ),
  );

/** Tells whether a token is the value of a filter option. */
const follows =
  (tokens: readonly string[]) =>
  (index: number): boolean =>
    pipe(
      Arr.get(tokens, index - ONE),
      Option.exists((previous) => FILTER_FLAGS.has(previous)),
    );

/** Finds the first token that is neither an option nor a filter value, which names the task. */
const specifierOf = (tokens: readonly string[]): Option.Option<string> =>
  pipe(
    tokens,
    Arr.findFirstIndex((token, index) => !Str.startsWith(FLAG)(token) && !follows(tokens)(index)),
    Option.flatMap((index) => Arr.get(tokens, index)),
  );

/** Tells whether the tokens include any of the given options. */
const hasAny =
  (flags: ReadonlySet<string>) =>
  (tokens: readonly string[]): boolean =>
    pipe(
      tokens,
      Arr.some((token) => flags.has(token)),
    );

/** Decides where a command looks for its task from its options. */
const scopeOf = (tokens: readonly string[]): Scope => {
  const filter = filterOf(tokens);
  if (Option.isSome(filter)) {
    return { kind: "package", name: filter.value };
  }
  if (hasAny(RECURSIVE_FLAGS)(tokens)) {
    return { kind: "anywhere" };
  }
  if (hasAny(ROOT_FLAGS)(tokens)) {
    return { kind: "root" };
  }
  return { kind: "here" };
};

/**
 * Reads the task and scope from a specifier, letting a package-qualified name override the options.
 */
const invocationOf =
  (tokens: readonly string[]) =>
  (specifier: string): Invocation => {
    const [owner, ...rest] = Str.split(specifier, TASK_SEPARATOR);
    return pipe(
      Arr.head(rest),
      Option.match({
        onNone: (): Invocation => ({ task: specifier, scope: scopeOf(tokens) }),
        onSome: (task): Invocation => ({ task, scope: { kind: "package", name: owner } }),
      }),
    );
  };

/** Reads the task a documented command runs, skipping commands written as templates. */
const parsed = (args: string): Option.Option<Invocation> => {
  const tokens = optionsOf(args);
  return pipe(
    specifierOf(tokens),
    Option.filter(
      () =>
        !pipe(
          tokens,
          Arr.some((token) => PLACEHOLDER.test(token)),
        ),
    ),
    Option.map(invocationOf(tokens)),
  );
};

/** Lists the directories enclosing a file, nearest first, ending at the workspace root. */
const ancestorsOf = (file: string): readonly string[] => {
  const parts = pipe(Str.split(file, SEPARATOR), Arr.dropRight(ONE));
  return [
    ...Arr.makeBy(parts.length, (index) =>
      pipe(parts, Arr.take(parts.length - index), Arr.join(SEPARATOR)),
    ),
    ROOT,
  ];
};

/** Tells whether a package directory matches a filter by its directory or package name. */
const named =
  (graph: TaskGraph, name: string) =>
  (directory: string): boolean =>
    directory === Str.replace(LOCAL_PREFIX, "")(name) ||
    pipe(
      Rec.get(graph.packages, directory),
      Option.exists((found) => found.name === name),
    );

/**
 * Lists the packages a command scope can run in, using the nearest enclosing package for a plain
 * command.
 */
const packagesOf =
  (graph: TaskGraph, file: string) =>
  (scope: Scope): readonly string[] => {
    const directories = Rec.keys(graph.packages);
    if (scope.kind === "anywhere") {
      return directories;
    }
    if (scope.kind === "root") {
      return [ROOT];
    }
    if (scope.kind === "package") {
      return pipe(directories, Arr.filter(named(graph, scope.name)));
    }
    return pipe(
      ancestorsOf(file),
      Arr.findFirst((directory) => Rec.has(graph.packages, directory)),
      Option.toArray,
    );
  };

/** Tells whether a package defines a task. */
const hasTask =
  (graph: TaskGraph, task: string) =>
  (directory: string): boolean =>
    pipe(
      Rec.values(graph.tasks),
      Arr.some((found) => found.package === directory && found.name === task),
    );

/** Describes a scope in words for the finding message. */
const whereOf = (scope: Scope, file: string): string => {
  if (scope.kind === "anywhere") {
    return "any package";
  }
  if (scope.kind === "root") {
    return "the workspace root";
  }
  if (scope.kind === "package") {
    return `package ${scope.name}`;
  }
  return `the package that holds ${file}`;
};

/** Tells whether no package in a command's scope defines its task. */
const isMissing =
  (graph: TaskGraph, file: string) =>
  ({ task, scope }: Invocation): boolean =>
    !pipe(packagesOf(graph, file)(scope), Arr.some(hasTask(graph, task)));

/** Reports every documented command in a file whose task cannot be found. */
const problemsIn = (
  graph: TaskGraph,
  absolute: (file: string) => string,
  { file, text }: Document,
): readonly Problem[] =>
  pipe(
    Arr.fromIterable(Str.matchAll(COMMAND)(text)),
    Arr.flatMap((match) =>
      pipe(
        Option.fromNullishOr(match.groups),
        Option.flatMap(Rec.get(ARGS)),
        Option.flatMap(parsed),
        Option.filter(isMissing(graph, file)),
        Option.map(({ task, scope }): Problem => ({
          file: absolute(file),
          ...positionOf(text)(match.index ?? START),
          rule: RULE,
          message: `${match[START]} runs task ${task}, but ${whereOf(scope, file)} has no such task. Fix the command or the task`,
        })),
        Option.toArray,
      ),
    ),
  );

/**
 * Tells whether a tracked file is an agent instruction file rather than another match of the
 * patterns.
 */
const isDocument = (file: string): boolean =>
  pipe(
    Str.split(file, SEPARATOR),
    Arr.last,
    Option.exists((name) => DOCUMENT_NAMES.has(name)),
  );

/**
 * Keeps the commands in agent instructions runnable, by checking that each documented vp run task
 * exists where it would run.
 * @internal
 */
export const checkDocumentedCommands = Effect.fn("checkDocumentedCommands")(
  function* checkDocumentedCommands(root: string) {
    const files = yield* RepositoryFiles;
    const listed = yield* files.trackedFiles(root, DOCUMENTS);
    const documents = yield* Effect.forEach(
      pipe(listed, Arr.filter(isDocument)),
      (file) =>
        files
          .readFile(files.join(root, file))
          .pipe(Effect.map(Option.map((text): Document => ({ file, text })))),
      { concurrency: "unbounded" },
    );
    const commanded = pipe(
      Arr.getSomes(documents),
      Arr.filter(({ text }) => Str.includes(COMMAND_START)(text)),
    );
    if (!Arr.isReadonlyArrayNonEmpty(commanded)) {
      return [];
    }
    const given = yield* GivenTaskGraph;
    const graph = yield* Option.match(given, {
      onNone: () => listedTasks(root),
      onSome: Effect.succeedSome,
    });
    const absolute = (file: string): string => files.join(root, file);
    return Option.match(graph, {
      onNone: (): readonly Problem[] => [
        {
          file: absolute(Arr.headNonEmpty(commanded).file),
          line: ONE,
          column: ONE,
          rule: RULE,
          message: "msch could not list the tasks with `vp run --json`",
        },
      ],
      onSome: (found) =>
        pipe(
          commanded,
          Arr.flatMap((document) => problemsIn(found, absolute, document)),
        ),
    });
  },
);
