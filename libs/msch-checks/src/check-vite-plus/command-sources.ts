import { AGENTS_FILE, CLAUDE_FILE, PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import { positionOf } from "@r_masseater/msch-workspace/text-position";
import type { runTasksIn } from "@r_masseater/msch-workspace/workspace";
import {
  keyName,
  literalOf,
  propertyValue,
  runTasksOf,
  workspaceDirectories,
} from "@r_masseater/msch-workspace/workspace";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Schema, pipe } from "effect";

import { shellStatements } from "#/literal-strings/index.ts";

import { COMMAND_KIND } from "./command-kinds.ts";
import type { CommandSource } from "./command-kinds.ts";
import { docSources } from "./doc-sources.ts";
import { agentSources, scriptSources } from "./json-command-sources.ts";
import { GIT_ATTR_EXCLUDED, STEP_FILE_GLOBS, runScriptsOf } from "./workflow-run.ts";

type RunTask = ReturnType<typeof runTasksIn>[number];

/** @hime5 msch.command-sources.root-directory */
const ROOT_DIRECTORY = ".";

/** @hime5 msch.command-sources.command-key */
const COMMAND_KEY = "command";

const EXCLUDED = GIT_ATTR_EXCLUDED;

/** @hime5 msch.command-sources.manifests */
const MANIFESTS: readonly string[] = [`:(glob)**/${PACKAGE_JSON_FILE}`, ...EXCLUDED];

/** @hime5 msch.command-sources.step-files */
const STEP_FILES: readonly string[] = [...STEP_FILE_GLOBS, ...EXCLUDED];

/** @hime5 msch.command-sources.hook-files */
const HOOK_FILES: readonly string[] = [":(glob).vite-hooks/*"];

/** @hime5 msch.command-sources.agent-files */
const AGENT_FILES: readonly string[] = [".claude/settings.json", ".mcp.json"];

/** @hime5 msch.command-sources.agent-docs */
const AGENT_DOCS: readonly string[] = [
  `:(glob)**/${AGENTS_FILE}`,
  `:(glob)**/${CLAUDE_FILE}`,
  ...EXCLUDED,
];

/** @hime5 msch.command-sources.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.command-sources.line */
const LINE = "\n";

/** @hime5 msch.command-sources.command-text */
const CommandText = Schema.Union([Schema.String, Schema.Array(Schema.String)]);

const decodeCommandText = Schema.decodeUnknownOption(CommandText);

/** @hime5 msch.command-sources.no-sources */
const NO_SOURCES: readonly CommandSource[] = [];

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
      shellStatements(source),
      Arr.map(({ pos, text }): CommandSource => ({
        kind: COMMAND_KIND.hook,
        file,
        position: positionOf(source)(pos),
        name,
        text,
      })),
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

const taskSources = Effect.fn(function* taskSources(root: string, directory: string) {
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

const workspaceTasks = Effect.fn(function* workspaceTasks(
  root: string,
  directories: readonly string[],
) {
  const found = yield* Effect.forEach(directories, (directory) => taskSources(root, directory), {
    concurrency: READ_CONCURRENCY,
  });
  return Arr.flatten(found);
});

const readSources = Effect.fn(function* readSources(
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
export const commandSources = Effect.fn(function* commandSources(root: string) {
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
