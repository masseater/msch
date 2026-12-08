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

/** @hime5 msch.command-sources.root-directory Directory of the repository root, whose run tasks are read along with those of every workspace. */
const ROOT_DIRECTORY = ".";

/** @hime5 msch.command-sources.command-key Property that holds the program of an agent server entry or a run task. */
const COMMAND_KEY = "command";

/** @hime5 msch.command-sources.arguments-key Property that holds the arguments passed after an agent server program. */
const ARGUMENTS_KEY = "args";

/** @hime5 msch.command-sources.excluded Pathspecs that leave vendored and generated files out of the command search. */
const EXCLUDED: readonly string[] = [
  ":(exclude,attr:linguist-vendored)",
  ":(exclude,attr:linguist-generated)",
];

/** @hime5 msch.command-sources.manifests Pathspecs of every package manifest whose scripts hold commands. */
const MANIFESTS: readonly string[] = [`:(glob)**/${PACKAGE_JSON_FILE}`, ...EXCLUDED];

/** @hime5 msch.command-sources.step-files Pathspecs of GitHub workflows and actions whose run steps hold commands. */
const STEP_FILES: readonly string[] = [
  ":(glob).github/workflows/*.yml",
  ":(glob).github/workflows/*.yaml",
  ":(glob)**/action.yml",
  ":(glob)**/action.yaml",
  ...EXCLUDED,
];

/** @hime5 msch.command-sources.hook-files Pathspecs of the git hooks Vite+ installs, each line of which is a command. */
const HOOK_FILES: readonly string[] = [":(glob).vite-hooks/*"];

/** @hime5 msch.command-sources.agent-files Claude Code settings and MCP server files whose entries launch commands. */
const AGENT_FILES: readonly string[] = [".claude/settings.json", ".mcp.json"];

/** @hime5 msch.command-sources.agent-docs Pathspecs of agent instruction documents that mention commands to run. */
const AGENT_DOCS: readonly string[] = [":(glob)**/AGENTS.md", ":(glob)**/CLAUDE.md", ...EXCLUDED];

/** @hime5 msch.command-sources.read-concurrency How many files are read at once while gathering commands. */
const READ_CONCURRENCY = 16;

/** @hime5 msch.command-sources.start Offset used when the text a command came from cannot be found again. */
const START = 0;

/** @hime5 msch.command-sources.first Column of a hook command, and the offset from a zero-based index to a line number. */
const FIRST = 1;

/** @hime5 msch.command-sources.line Separator between lines of a hook and between the parts of a multi-command task. */
const LINE = "\n";

export interface CommandSource {
  readonly kind: CommandKind;
  readonly file: string;
  readonly position: Pick<Problem, "line" | "column">;
  readonly name: string;
  readonly text: string;
}

const CommandText = Schema.Union([Schema.String, Schema.Array(Schema.String)]);

const decodeCommandText = Schema.decodeUnknownOption(CommandText);

const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown));

const decodeArguments = Schema.decodeUnknownOption(Schema.Array(Schema.String));

/** @hime5 msch.command-sources.no-sources Result for a file or workspace that holds no commands. */
const NO_SOURCES: readonly CommandSource[] = [];

const offsetOf = (source: string, text: string): number =>
  pipe(
    Str.indexOf(text)(source),
    Option.getOrElse(() => START),
  );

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

const commandsIn = (node: unknown): readonly string[] => [
  ...Option.toArray(commandIn(node)),
  ...pipe(childrenOf(node), Arr.flatMap(commandsIn)),
];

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

const taskCommand = (value: unknown): Option.Option<string> =>
  pipe(
    propertyValue(COMMAND_KEY)(value),
    Option.orElse(() => Option.some(value)),
    Option.flatMap(literalOf),
    Option.flatMap(decodeCommandText),
    Option.map((command) => Arr.join(Arr.ensure(command), LINE)),
  );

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

const workspaceTasks = Effect.fn("workspaceTasks")(function* workspaceTasks(
  root: string,
  directories: readonly string[],
) {
  const found = yield* Effect.forEach(directories, (directory) => taskSources(root, directory), {
    concurrency: READ_CONCURRENCY,
  });
  return Arr.flatten(found);
});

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

/** @internal */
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
