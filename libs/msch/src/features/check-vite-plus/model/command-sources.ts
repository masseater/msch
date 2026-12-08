import { PACKAGE_JSON_FILE } from "@r_masseater/node-repo/kestrion";
import { decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import type { Problem } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  Array as Arr,
  Effect,
  Option,
  Predicate,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";

import { positionOf } from "#/shared/lib/text-position.ts";
import { runScriptsOf } from "#/shared/lib/workflow-run.ts";
import {
  childrenOf,
  keyName,
  literalOf,
  propertyValue,
  runTasksOf,
  workspaceDirectories,
} from "#/shared/workspace/index.ts";
import type { RunTask } from "#/shared/workspace/index.ts";

import { COMMAND_KIND } from "./command-kinds.ts";
import type { CommandKind } from "./command-kinds.ts";
import { docSources } from "./doc-sources.ts";

/**
 * Directory of the repository root, whose run tasks are read along with those of every workspace.
 * @hime5 msch.command-sources.root-directory
 */
const ROOT_DIRECTORY = ".";

/**
 * Property that holds the program of an agent server entry or a run task.
 * @hime5 msch.command-sources.command-key
 */
const COMMAND_KEY = "command";

/**
 * Property that holds the arguments passed after an agent server program.
 * @hime5 msch.command-sources.arguments-key
 */
const ARGUMENTS_KEY = "args";

/**
 * Pathspecs that leave vendored and generated files out of the command search.
 * @hime5 msch.command-sources.excluded
 */
const EXCLUDED: readonly string[] = [
  ":(exclude,attr:linguist-vendored)",
  ":(exclude,attr:linguist-generated)",
];

/**
 * Pathspecs of every package manifest whose scripts hold commands.
 * @hime5 msch.command-sources.manifests
 */
const MANIFESTS: readonly string[] = [`:(glob)**/${PACKAGE_JSON_FILE}`, ...EXCLUDED];

/**
 * Pathspecs of GitHub workflows and actions whose run steps hold commands.
 * @hime5 msch.command-sources.step-files
 */
const STEP_FILES: readonly string[] = [
  ":(glob).github/workflows/*.yml",
  ":(glob).github/workflows/*.yaml",
  ":(glob)**/action.yml",
  ":(glob)**/action.yaml",
  ...EXCLUDED,
];

/**
 * Pathspecs of the git hooks Vite+ installs, each line of which is a command.
 * @hime5 msch.command-sources.hook-files
 */
const HOOK_FILES: readonly string[] = [":(glob).vite-hooks/*"];

/**
 * Claude Code settings and MCP server files whose entries launch commands.
 * @hime5 msch.command-sources.agent-files
 */
const AGENT_FILES: readonly string[] = [".claude/settings.json", ".mcp.json"];

/**
 * Pathspecs of agent instruction documents that mention commands to run.
 * @hime5 msch.command-sources.agent-docs
 */
const AGENT_DOCS: readonly string[] = [":(glob)**/AGENTS.md", ":(glob)**/CLAUDE.md", ...EXCLUDED];

/**
 * How many files are read at once while gathering commands.
 * @hime5 msch.command-sources.read-concurrency
 */
const READ_CONCURRENCY = 16;

/**
 * Offset used when the text a command came from cannot be found again.
 * @hime5 msch.command-sources.start
 */
const START = 0;

/**
 * Column of a hook command, and the offset from a zero-based index to a line number.
 * @hime5 msch.command-sources.first
 */
const FIRST = 1;

/**
 * Separator between lines of a hook and between the parts of a multi-command task.
 * @hime5 msch.command-sources.line
 */
const LINE = "\n";

/** A command found in a repository with where it was written, so checks can report on it. */
export interface CommandSource {
  readonly kind: CommandKind;
  readonly file: string;
  readonly position: Pick<Problem, "line" | "column">;
  readonly name: string;
  readonly text: string;
}

/** A run task command given as one string or a list of strings. */
const CommandText = Schema.Union([Schema.String, Schema.Array(Schema.String)]);

/** Reads a task's command literal as a string or a list of strings. */
const decodeCommandText = Schema.decodeUnknownOption(CommandText);

/** Parses a JSON settings file into an unknown value. */
const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown));

/** Reads the argument list of an agent server entry. */
const decodeArguments = Schema.decodeUnknownOption(Schema.Array(Schema.String));

/**
 * Result for a file or workspace that holds no commands.
 * @hime5 msch.command-sources.no-sources
 */
const NO_SOURCES: readonly CommandSource[] = [];

/** Finds where some text starts in a source, falling back to its beginning. */
const offsetOf = (source: string, text: string): number =>
  pipe(
    Str.indexOf(text)(source),
    Option.getOrElse(() => START),
  );

/** Lists the scripts of a package manifest as commands. */
const scriptSources =
  (file: string) =>
  (source: string): readonly CommandSource[] =>
    pipe(
      decodePackageJson(source),
      Option.flatMap(({ scripts }) => Option.fromUndefinedOr(scripts)),
      Option.map(Rec.toEntries),
      Option.getOrElse((): readonly (readonly [string, string])[] => []),
      Arr.map(([name, text]): CommandSource => {
        const offset = offsetOf(source, `"${name}"`);
        return {
          kind: COMMAND_KIND.script,
          file,
          position: positionOf(source)(offset),
          name,
          text,
        };
      }),
    );

/** Lists the run steps of a workflow or action as commands. */
const stepSources =
  (file: string) =>
  (source: string): readonly CommandSource[] =>
    pipe(
      runScriptsOf(source),
      Arr.map(({ text, start }): CommandSource => ({
        kind: COMMAND_KIND.step,
        file,
        position: positionOf(source)(start),
        name: "run",
        text,
      })),
    );

/** Lists every line of a git hook as a command. */
const hookSources =
  (file: string, name: string) =>
  (source: string): readonly CommandSource[] =>
    pipe(
      Str.split(source, LINE),
      Arr.map((text, index): CommandSource => ({
        kind: COMMAND_KIND.hook,
        file,
        position: { line: index + FIRST, column: FIRST },
        name,
        text,
      })),
    );

/** Reads the program and arguments of a settings entry as one command line. */
const commandIn = (node: unknown): Option.Option<string> => {
  if (!Predicate.isReadonlyObject(node)) {
    return Option.none();
  }
  const record: Readonly<Record<string, unknown>> = node;
  return pipe(
    Option.fromUndefinedOr(record[COMMAND_KEY]),
    Option.filter(Predicate.isString),
    Option.map((command) =>
      pipe(
        decodeArguments(record[ARGUMENTS_KEY]),
        Option.getOrElse((): readonly string[] => []),
        Arr.prepend(command),
        Arr.join(" "),
      ),
    ),
  );
};

/** Collects command lines from every entry nested in a settings value. */
const commandsIn = (node: unknown): readonly string[] => [
  ...Option.toArray(commandIn(node)),
  ...pipe(childrenOf(node), Arr.flatMap(commandsIn)),
];

/** Lists the commands that Claude Code settings or MCP configuration would launch. */
const agentSources =
  (file: string) =>
  (source: string): readonly CommandSource[] =>
    pipe(
      decodeJson(source),
      Option.map(commandsIn),
      Option.getOrElse((): readonly string[] => []),
      Arr.map((text): CommandSource => {
        const program = Arr.headNonEmpty(Str.split(text, " "));
        const offset = offsetOf(source, `"${program}"`);
        return {
          kind: COMMAND_KIND.agent,
          file,
          position: positionOf(source)(offset),
          name: COMMAND_KEY,
          text,
        };
      }),
    );

/** Reads the command of a run task, written alone or under a command property. */
const taskCommand = (value: unknown): Option.Option<string> =>
  pipe(
    propertyValue(COMMAND_KEY)(value),
    Option.orElse(() => Option.some(value)),
    Option.flatMap(literalOf),
    Option.flatMap(decodeCommandText),
    Option.map((command) => Arr.join(Arr.ensure(command), LINE)),
  );

/** Turns one run task of a config into a command with its position. */
const taskSource =
  (file: string, source: string) =>
  (task: RunTask): Option.Option<CommandSource> =>
    pipe(
      taskCommand(task.value),
      Option.map((text) => ({
        kind: COMMAND_KIND.task,
        file,
        position: positionOf(source)(task.start),
        name: keyName(task.key),
        text,
      })),
    );

/** Lists the run task commands of one workspace's Vite+ config. */
const taskSources = Effect.fn("taskSources")(function* taskSources(
  root: string,
  directory: string,
) {
  const found = yield* runTasksOf(root, directory);
  if (Option.isNone(found)) {
    return NO_SOURCES;
  }
  const { file, source, tasks } = found.value;
  return pipe(
    tasks,
    Arr.flatMap((task) => Option.toArray(taskSource(file, source)(task))),
  );
});

/** Lists the run task commands of several workspaces. */
const workspaceTasks = Effect.fn("workspaceTasks")(function* workspaceTasks(
  root: string,
  directories: readonly string[],
) {
  const found = yield* Effect.forEach(directories, (directory) => taskSources(root, directory), {
    concurrency: READ_CONCURRENCY,
  });
  return Arr.flatten(found);
});

/** Reads named files and turns each into commands with a given reader. */
const readSources = Effect.fn("readSources")(function* readSources(
  root: string,
  names: readonly string[],
  sourcesOf: (file: string, name: string) => (source: string) => readonly CommandSource[],
) {
  const files = yield* RepositoryFiles;
  const found = yield* Effect.forEach(
    names,
    (name) => {
      const file = files.join(root, name);
      const sourcesIn = Option.match({ onNone: () => NO_SOURCES, onSome: sourcesOf(file, name) });
      return files.readFile(file).pipe(Effect.map(sourcesIn));
    },
    { concurrency: READ_CONCURRENCY },
  );
  return Arr.flatten(found);
});

/**
 * Gathers every command a repository writes in scripts, tasks, workflows, hooks, agent settings and
 * documents.
 * @internal
 */
export const commandSources = Effect.fn("commandSources")(function* commandSources(root: string) {
  const files = yield* RepositoryFiles;
  const [manifests, steps, hooks, docs, workspaces] = yield* Effect.all(
    [
      files.matchingFiles(root, MANIFESTS),
      files.matchingFiles(root, STEP_FILES),
      files.matchingFiles(root, HOOK_FILES),
      files.matchingFiles(root, AGENT_DOCS),
      workspaceDirectories(root),
    ],
    { concurrency: "unbounded" },
  );
  const found = yield* Effect.all(
    [
      readSources(root, manifests, scriptSources),
      readSources(root, steps, stepSources),
      readSources(root, hooks, hookSources),
      readSources(root, AGENT_FILES, agentSources),
      readSources(root, docs, docSources),
      workspaceTasks(root, Arr.dedupe([ROOT_DIRECTORY, ...workspaces])),
    ],
    { concurrency: "unbounded" },
  );
  return Arr.flatten(found);
});
