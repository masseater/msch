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

/** @hime5 msch.command-entries.outside-bin-rule Rule reporting a task that runs a file kept outside bin. */
const OUTSIDE_BIN: RuleName = "command-outside-bin";

/** @hime5 msch.command-entries.unrun-rule Rule reporting a command in bin that nothing runs. */
const UNRUN: RuleName = "unrun-command";

/** @hime5 msch.command-entries.scripts-rule Rule reporting a scripts folder in a workspace. */
const SCRIPTS: RuleName = "scripts-directory";

/** @hime5 msch.command-entries.code-in-bin-rule Rule reporting a file in bin that is not a command. */
const CODE_IN_BIN: RuleName = "code-in-bin";

/** @hime5 msch.command-entries.bin Folder where every workspace keeps its commands. */
const BIN = "bin";

/** @hime5 msch.command-entries.scripts-directory Folder name of the old scripts layout that commands move out of. */
const SCRIPTS_DIRECTORY = "scripts";

/** @hime5 msch.command-entries.workflow-directory Folder of GitHub workflows, searched for commands they run. */
const WORKFLOW_DIRECTORY = ".github/";

/** @hime5 msch.command-entries.separator Path separator joining a workspace folder and a file. */
const SEPARATOR = "/";

/** @hime5 msch.command-entries.current Leading current-folder prefix removed from manifest paths. */
const CURRENT = "./";

/** @hime5 msch.command-entries.read-concurrency How many files or workspaces are read at once. */
const READ_CONCURRENCY = 8;

/** @hime5 msch.command-entries.first Line and column of a finding about a whole file. */
const FIRST = 1;

/** @hime5 msch.command-entries.run-file Matches a script file that node or a similar runtime runs inside a task command. */
const RUN_FILE =
  /(?:^|[\s;&|(])(?:node|vpx|tsx|bun|deno)\s+(?:-\S+\s+)*(?<file>[^\s;&|)]+\.[cm]?[jt]s)\b/gu;

/** @hime5 msch.command-entries.command Matches a TypeScript command directly inside bin. */
const COMMAND = /^bin\/[^/]+\.[cm]?ts$/u;

/** @hime5 msch.command-entries.command-file Matches any file directly inside bin. */
const COMMAND_FILE = /^bin\/[^/]+$/u;

/** @hime5 msch.command-entries.not-command Matches test, declaration and test support files, which are never commands. */
const NOT_COMMAND = /\.(?:test|d|test\.support)\.[cm]?ts$/u;

interface CommandRun {
  readonly path: string;
  readonly start: number;
}

interface Entries {
  readonly all: readonly string[];
  readonly bins: readonly string[];
}

/** @hime5 msch.command-entries.no-entries Entries of a workspace without a manifest. */
const NO_ENTRIES: Entries = { all: [], bins: [] };

const withoutCurrent = (path: string): string =>
  Str.replace(new RegExp(`^${CURRENT}`, "u"), "")(path);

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

const targetPaths = (held: unknown): readonly string[] =>
  pipe(targetsIn(held), Arr.map(withoutCurrent));

const entriesOf = (manifest: PackageJson): Entries => {
  const bins = targetPaths(manifest.bin);
  return { all: [...bins, ...targetPaths(manifest.main), ...targetPaths(manifest.exports)], bins };
};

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

const isCommand = (path: string): boolean => COMMAND.test(path) && !NOT_COMMAND.test(path);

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

const workflowText = Effect.fn("workflowText")(function* workflowText(root: string) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const workflows = pipe(listed, Arr.filter(Str.startsWith(WORKFLOW_DIRECTORY)));
  const texts = yield* Effect.forEach(workflows, (file) => files.readFile(files.join(root, file)), {
    concurrency: READ_CONCURRENCY,
  });
  return pipe(Arr.getSomes(texts), Arr.join("\n"));
});

const workspacePath = (directory: string, path: string): string =>
  pipe([directory, path], Arr.filter(Str.isNonEmpty), Arr.join(SEPARATOR));

interface OutsideInput {
  readonly file: string;
  readonly source: string;
  readonly runs: readonly CommandRun[];
  readonly entries: Entries;
}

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

const runsOf = (program: unknown): readonly CommandRun[] =>
  pipe(nestedValues(RUN_TASKS)(program), Arr.flatMap(stringsIn), Arr.flatMap(runsIn));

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

const isCommandFile = (path: string): boolean =>
  isCommand(path) || (COMMAND_FILE.test(path) && NOT_COMMAND.test(path));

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

/** @internal */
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
