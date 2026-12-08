import { targetsIn } from "@r_masseater/node-repo/kestrion";
import type { PackageJson } from "@r_masseater/node-repo/kestrion";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, String as Str, pipe } from "effect";

import { positionOf } from "#/shared/lib/text-position.ts";
import { readManifest } from "#/shared/package/index.ts";
import {
  nestedValues,
  RUN_TASKS,
  stringsIn,
  workspaceConfigOf,
  workspaceDirectories,
} from "#/shared/workspace/index.ts";
import type { FoundString } from "#/shared/workspace/index.ts";

/**
 * Rule reporting a task that runs a file kept outside bin.
 * @hime5 msch.command-entries.outside-bin-rule
 */
const OUTSIDE_BIN: RuleName = "command-outside-bin";

/**
 * Rule reporting a command in bin that nothing runs.
 * @hime5 msch.command-entries.unrun-rule
 */
const UNRUN: RuleName = "unrun-command";

/**
 * Rule reporting a scripts folder in a workspace.
 * @hime5 msch.command-entries.scripts-rule
 */
const SCRIPTS: RuleName = "scripts-directory";

/**
 * Rule reporting a file in bin that is not a command.
 * @hime5 msch.command-entries.code-in-bin-rule
 */
const CODE_IN_BIN: RuleName = "code-in-bin";

/**
 * Folder where every workspace keeps its commands.
 * @hime5 msch.command-entries.bin
 */
const BIN = "bin";

/**
 * Folder name of the old scripts layout that commands move out of.
 * @hime5 msch.command-entries.scripts-directory
 */
const SCRIPTS_DIRECTORY = "scripts";

/**
 * Folder of GitHub workflows, searched for commands they run.
 * @hime5 msch.command-entries.workflow-directory
 */
const WORKFLOW_DIRECTORY = ".github/";

/**
 * Path separator joining a workspace folder and a file.
 * @hime5 msch.command-entries.separator
 */
const SEPARATOR = "/";

/**
 * Leading current-folder prefix removed from manifest paths.
 * @hime5 msch.command-entries.current
 */
const CURRENT = "./";

/**
 * How many files or workspaces are read at once.
 * @hime5 msch.command-entries.read-concurrency
 */
const READ_CONCURRENCY = 8;

/**
 * Line and column of a finding about a whole file.
 * @hime5 msch.command-entries.first
 */
const FIRST = 1;

/**
 * Matches a script file that node or a similar runtime runs inside a task command.
 * @hime5 msch.command-entries.run-file
 */
const RUN_FILE =
  /(?:^|[\s;&|(])(?:node|vpx|tsx|bun|deno)\s+(?:-\S+\s+)*(?<file>[^\s;&|)]+\.[cm]?[jt]s)\b/gu;

/**
 * Matches a TypeScript command directly inside bin.
 * @hime5 msch.command-entries.command
 */
const COMMAND = /^bin\/[^/]+\.[cm]?ts$/u;

/**
 * Matches any file directly inside bin.
 * @hime5 msch.command-entries.command-file
 */
const COMMAND_FILE = /^bin\/[^/]+$/u;

/**
 * Matches test, declaration and test support files, which are never commands.
 * @hime5 msch.command-entries.not-command
 */
const NOT_COMMAND = /\.(?:test|d|test\.support)\.[cm]?ts$/u;

/** A script file a task runs and where in the config the run is written. */
interface CommandRun {
  readonly path: string;
  readonly start: number;
}

/** Files a package manifest exposes, all of them and those listed as bins. */
interface Entries {
  readonly all: readonly string[];
  readonly bins: readonly string[];
}

/**
 * Entries of a workspace without a manifest.
 * @hime5 msch.command-entries.no-entries
 */
const NO_ENTRIES: Entries = { all: [], bins: [] };

/** Drops a leading current-folder prefix so manifest paths compare with run paths. */
const withoutCurrent = (path: string): string =>
  Str.replace(new RegExp(`^${CURRENT}`, "u"), "")(path);

/** Finds the script files a task string runs, with their offsets. */
const runsIn = ({ text, start }: FoundString): readonly CommandRun[] =>
  pipe(
    Arr.fromIterable(Str.matchAll(RUN_FILE)(text)),
    Arr.flatMap((found) =>
      pipe(
        Option.fromUndefinedOr(found.groups),
        Option.flatMap(Rec.get("file")),
        Option.map((path) => ({ path: withoutCurrent(path), start })),
        Option.toArray,
      ),
    ),
  );

/** Lists the file paths a manifest field points to, without a current-folder prefix. */
const targetPaths = (held: unknown): readonly string[] =>
  pipe(targetsIn(held), Arr.map(withoutCurrent));

/** Collects the bin, main and export files of a manifest. */
const entriesOf = (manifest: PackageJson): Entries => {
  const bins = targetPaths(manifest.bin);
  return { all: [...bins, ...targetPaths(manifest.main), ...targetPaths(manifest.exports)], bins };
};

/** Reads the files a workspace manifest exposes, none when it has no manifest. */
const declaredEntries = Effect.fn("declaredEntries")(function* declaredEntries(
  root: string,
  directory: string,
) {
  const files = yield* RepositoryFiles;
  const manifest = yield* readManifest(files.join(root, directory));
  return pipe(
    manifest,
    Option.map(entriesOf),
    Option.getOrElse(() => NO_ENTRIES),
  );
});

/** Tells whether a path is a TypeScript command in bin and not a test or declaration. */
const isCommand = (path: string): boolean => COMMAND.test(path) && !NOT_COMMAND.test(path);

/** Lists the commands in a workspace's bin folder. */
const commandFilesIn = Effect.fn("commandFilesIn")(function* commandFilesIn(
  root: string,
  directory: string,
) {
  const files = yield* RepositoryFiles;
  const names = yield* files.readDirectory(files.join(root, directory, BIN));
  return pipe(
    names,
    Arr.map((name) => `${BIN}${SEPARATOR}${name}`),
    Arr.filter(isCommand),
  );
});

/** Joins the text of all GitHub workflows so commands they run can be found. */
const workflowText = Effect.fn("workflowText")(function* workflowText(root: string) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const workflows = pipe(listed, Arr.filter(Str.startsWith(WORKFLOW_DIRECTORY)));
  const texts = yield* Effect.forEach(workflows, (file) => files.readFile(files.join(root, file)), {
    concurrency: READ_CONCURRENCY,
  });
  return pipe(Arr.getSomes(texts), Arr.join("\n"));
});

/** Joins a workspace folder and a path, leaving out an empty root folder. */
const workspacePath = (directory: string, path: string): string =>
  pipe([directory, path], Arr.filter(Str.isNonEmpty), Arr.join(SEPARATOR));

/**
 * What reporting runs outside bin needs: the config file, its text, its runs and the exposed
 * entries.
 */
interface OutsideInput {
  readonly file: string;
  readonly source: string;
  readonly runs: readonly CommandRun[];
  readonly entries: Entries;
}

/** Reports each task that runs a file outside bin that the manifest does not expose. */
const outsideProblems = ({ file, source, runs, entries }: OutsideInput): readonly Problem[] =>
  pipe(
    runs,
    Arr.filter(({ path }) => !COMMAND.test(path) && !Arr.contains(entries.all, path)),
    Arr.map(({ path, start }): Problem => ({
      file,
      ...positionOf(source)(start),
      rule: OUTSIDE_BIN,
      message: `A task runs ${path}. Put each file that a task runs at ${BIN}/<name>.ts, the one place where every workspace keeps its commands, so that fallow and the other tools find it without a list of files.`,
    })),
  );

/** Finds the script files run by the tasks of a workspace config. */
const runsOf = (program: unknown): readonly CommandRun[] =>
  pipe(nestedValues(RUN_TASKS)(program), Arr.flatMap(stringsIn), Arr.flatMap(runsIn));

/** Reports the runs outside bin and the unused commands of one workspace. */
const problemsIn = Effect.fn("problemsIn")(function* problemsIn(
  root: string,
  directory: string,
  workflows: string,
) {
  const files = yield* RepositoryFiles;
  const config = yield* workspaceConfigOf(root, directory);
  const entries = yield* declaredEntries(root, directory);
  const commands = yield* commandFilesIn(root, directory);
  const runs = pipe(
    config,
    Option.map(({ program }) => runsOf(program)),
    Option.getOrElse((): readonly CommandRun[] => []),
  );
  const runPaths = pipe(
    runs,
    Arr.map(({ path }) => path),
  );
  const outside = pipe(
    config,
    Option.map(({ file, source }) => outsideProblems({ file, source, runs, entries })),
    Option.getOrElse((): readonly Problem[] => []),
  );
  const isRun = (path: string): boolean =>
    Arr.contains(runPaths, path) ||
    Arr.contains(entries.bins, path) ||
    Str.includes(workspacePath(directory, path))(workflows);
  const unrun = pipe(
    commands,
    Arr.filter((path) => !isRun(path)),
    Arr.map((path): Problem => ({
      file: files.join(root, directory, path),
      line: FIRST,
      column: FIRST,
      rule: UNRUN,
      message: `No task, package.json bin or workflow runs ${workspacePath(directory, path)}. Files in ${BIN}/ are entry points for fallow, so an unused one is never reported. Run it from a task or delete it.`,
    })),
  );
  return [...outside, ...unrun];
});

/** Reports a scripts folder in a workspace. */
const scriptsProblem = Effect.fn("scriptsProblem")(function* scriptsProblem(
  root: string,
  directory: string,
) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, directory, SCRIPTS_DIRECTORY);
  const isDirectory = yield* files.isDirectory(file);
  return pipe(
    isDirectory,
    Option.filter(Boolean),
    Option.map((): Problem => ({
      file,
      line: FIRST,
      column: FIRST,
      rule: SCRIPTS,
      message: `${workspacePath(directory, SCRIPTS_DIRECTORY)} is a scripts directory. Put each command at ${BIN}/<name>.ts and the code that it shares in the package's own source, so that every workspace runs its commands the same way.`,
    })),
  );
});

/** Tells whether a file belongs in bin, as a command or as its test or declaration. */
const isCommandFile = (path: string): boolean =>
  isCommand(path) || (COMMAND_FILE.test(path) && NOT_COMMAND.test(path));

/** Reports files in a workspace's bin folder that are not commands. */
const codeInBinProblems = Effect.fn("codeInBinProblems")(function* codeInBinProblems(
  root: string,
  directory: string,
) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const prefix = workspacePath(directory, `${BIN}${SEPARATOR}`);
  return pipe(
    listed,
    Arr.filter(Str.startsWith(prefix)),
    Arr.filter((file) => !isCommandFile(`${BIN}${SEPARATOR}${Str.slice(prefix.length)(file)}`)),
    Arr.map((file): Problem => ({
      file: files.join(root, file),
      line: FIRST,
      column: FIRST,
      rule: CODE_IN_BIN,
      message: `${file} is in ${BIN}/ but is not a command. Put only commands at ${BIN}/<name>.ts and the code that they share in the package own source, in a slice under src/, so that fallow judges it as ordinary code instead of as an entry point that is never reported unused.`,
    })),
  );
});

/**
 * Checks across all workspaces that commands live in bin, are run by something, and that bin holds
 * only commands.
 * @internal
 */
export const checkCommandEntries = Effect.fn("checkCommandEntries")(function* checkCommandEntries(
  root: string,
) {
  const directories = yield* workspaceDirectories(root);
  const all = ["", ...directories];
  const workflows = yield* workflowText(root);
  const found = yield* Effect.forEach(all, (directory) => problemsIn(root, directory, workflows), {
    concurrency: READ_CONCURRENCY,
  });
  const scripts = yield* Effect.forEach(all, (directory) => scriptsProblem(root, directory), {
    concurrency: READ_CONCURRENCY,
  });
  const code = yield* Effect.forEach(all, (directory) => codeInBinProblems(root, directory), {
    concurrency: READ_CONCURRENCY,
  });
  return [...Arr.flatten(found), ...Arr.getSomes(scripts), ...Arr.flatten(code)];
});
