import { SCRIPT_EXTENSION, TEST_FILE_MARKER } from "@r_masseater/glossary";
import { RUN_TASKS } from "@r_masseater/msch-vocabulary";
import { positionOf } from "@r_masseater/msch-workspace/text-position";
import {
  nestedValues,
  stringsIn,
  workspaceConfigOf,
  workspaceDirectories,
} from "@r_masseater/msch-workspace/workspace";
import { binEntriesOf, publicEntriesOf } from "@r_masseater/pnpm-files";
import type { optionalPeerNames } from "@r_masseater/pnpm-files";
import { withoutPrefix } from "@r_masseater/quinvaro";
import { readManifest } from "@r_masseater/repo-kit/package-dependencies";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  Array as Arr,
  Effect,
  Option,
  Predicate,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";
import { extname } from "pathe";

type FoundString = ReturnType<typeof stringsIn>[number];

type PackageJson = Parameters<typeof optionalPeerNames>[0];
type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.command-entries.outside-bin-rule */
const OUTSIDE_BIN: RuleName = "command-outside-bin";

/** @hime5 msch.command-entries.unrun-rule */
const UNRUN: RuleName = "unrun-command";

/** @hime5 msch.command-entries.scripts-rule */
const SCRIPTS: RuleName = "scripts-directory";

/** @hime5 msch.command-entries.code-in-bin-rule */
const CODE_IN_BIN: RuleName = "code-in-bin";

/** @hime5 msch.command-entries.bin */
const BIN = "bin";

/** @hime5 msch.command-entries.scripts-directory */
const SCRIPTS_DIRECTORY = "scripts";

/** @hime5 msch.command-entries.workflow-directory */
const WORKFLOW_DIRECTORY = ".github/";

/** @hime5 msch.command-entries.separator */
const SEPARATOR = "/";

/** @hime5 msch.command-entries.current */
const CURRENT = "./";

/** @hime5 msch.command-entries.read-concurrency */
const READ_CONCURRENCY = 8;

/** @hime5 msch.command-entries.file-start */
const FILE_START = 1;

/** @hime5 msch.command-entries.run-file */
const RUN_FILE =
  /(?:^|[\s;&|(])(?:node|vpx|tsx|bun|deno)\s+(?:-\S+\s+)*(?<file>[^\s;&|)]+\.[cm]?[jt]s)\b/gu;

const COMMAND_EXTENSIONS: ReadonlySet<string> = new Set([
  SCRIPT_EXTENSION.ts,
  SCRIPT_EXTENSION.mts,
  SCRIPT_EXTENSION.cts,
]);

/** @hime5 msch.command-entries.not-command-suffixes */
const NOT_COMMAND_SUFFIXES: readonly string[] = [TEST_FILE_MARKER, ".d", ".test.fixture"];

/** @hime5 msch.command-entries.command-run */
interface CommandRun {
  readonly path: string;
  readonly start: number;
}

/** @hime5 msch.command-entries.entries */
interface Entries {
  readonly all: readonly string[];
  readonly bins: readonly string[];
}

/** @hime5 msch.command-entries.no-entries */
const NO_ENTRIES: Entries = { all: [], bins: [] };

/** @hime5 msch.command-entries.start */
const START = 0;

/** @hime5 msch.command-entries.command-path-parts */
const COMMAND_PATH_PARTS = 2;

const isCommandFilePath = (path: string): boolean => {
  const parts = Str.split(SEPARATOR)(path);
  const [directory, fileName] = parts;
  return (
    parts.length === COMMAND_PATH_PARTS &&
    directory === BIN &&
    Predicate.isString(fileName) &&
    Str.isNonEmpty(fileName)
  );
};

const isCommandPath = (path: string): boolean =>
  isCommandFilePath(path) && COMMAND_EXTENSIONS.has(extname(path));

const isNotCommand = (path: string): boolean => {
  const extension = extname(path);
  if (!COMMAND_EXTENSIONS.has(extension)) {
    return false;
  }
  const stem = Str.slice(START, -extension.length)(path);
  return pipe(
    NOT_COMMAND_SUFFIXES,
    Arr.some((suffix) => Str.endsWith(suffix)(stem)),
  );
};

const withoutCurrent = withoutPrefix(CURRENT);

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

const entriesOf = (manifest: PackageJson): Entries => {
  const bins = pipe(
    binEntriesOf(manifest),
    Arr.map(([, target]) => withoutCurrent(target)),
  );
  const main = pipe(Arr.fromNullishOr(manifest.main), Arr.map(withoutCurrent));
  const exported = pipe(
    publicEntriesOf(manifest),
    Arr.flatMap(({ targets }) => targets),
    Arr.map(({ file }) => file),
  );
  return { all: [...bins, ...main, ...exported], bins };
};

const declaredEntries = Effect.fn(function* declaredEntries(root: string, directory: string) {
  const files = yield* RepositoryFiles;
  const manifest = yield* readManifest(files.join(root, directory));
  return pipe(
    manifest,
    Option.map(entriesOf),
    Option.getOrElse(() => NO_ENTRIES),
  );
});

const isCommand = (path: string): boolean => isCommandPath(path) && !isNotCommand(path);

/** @internal */
export const commandFilesIn = Effect.fn(function* commandFilesIn(root: string, directory: string) {
  const files = yield* RepositoryFiles;
  const names = yield* files.readDirectory(files.join(root, directory, BIN));
  return pipe(
    names,
    Arr.map((name) => `${BIN}${SEPARATOR}${name}`),
    Arr.filter(isCommand),
  );
});

const workflowText = Effect.fn(function* workflowText(root: string) {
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

/** @hime5 msch.command-entries.outside-input */
interface OutsideInput {
  readonly file: string;
  readonly source: string;
  readonly runs: readonly CommandRun[];
  readonly entries: Entries;
}

const outsideProblems = ({ file, source, runs, entries }: OutsideInput): readonly Problem[] =>
  pipe(
    runs,
    Arr.filter(({ path }) => !isCommandPath(path) && !Arr.contains(entries.all, path)),
    Arr.map(({ path, start }): Problem => ({
      file,
      ...positionOf(source)(start),
      rule: OUTSIDE_BIN,
      message: `A task runs ${path}. Put each file that a task runs at ${BIN}/<name>.ts of its workspace, the one place where every workspace keeps its commands, so that fallow and the other tools find it without a list of files.`,
    })),
  );

const runsOf = (program: unknown): readonly CommandRun[] =>
  pipe(nestedValues(RUN_TASKS)(program), Arr.flatMap(stringsIn), Arr.flatMap(runsIn));

const problemsIn = Effect.fn(function* problemsIn(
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
      line: FILE_START,
      column: FILE_START,
      rule: UNRUN,
      message: `No task, package.json bin or workflow runs ${workspacePath(directory, path)}. Files in ${BIN}/ are entry points for fallow, so an unused one is never reported. Run it from a task or delete it.`,
    })),
  );
  return [...outside, ...unrun];
});

const scriptsProblem = Effect.fn(function* scriptsProblem(root: string, directory: string) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, directory, SCRIPTS_DIRECTORY);
  const isDirectory = yield* files.isDirectory(file);
  return pipe(
    isDirectory,
    Option.filter(Boolean),
    Option.map((): Problem => ({
      file,
      line: FILE_START,
      column: FILE_START,
      rule: SCRIPTS,
      message: `${workspacePath(directory, SCRIPTS_DIRECTORY)} is a scripts directory. Put each command at ${BIN}/<name>.ts of the workspace it belongs to and the code that it shares in that workspace's own source, so that every workspace runs its commands the same way.`,
    })),
  );
});

const isCommandFile = (path: string): boolean =>
  isCommand(path) || (isCommandFilePath(path) && isNotCommand(path));

const codeInBinProblems = Effect.fn(function* codeInBinProblems(root: string, directory: string) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const prefix = workspacePath(directory, `${BIN}${SEPARATOR}`);
  return pipe(
    listed,
    Arr.filter(Str.startsWith(prefix)),
    Arr.filter((file) => !isCommandFile(`${BIN}${SEPARATOR}${Str.slice(prefix.length)(file)}`)),
    Arr.map((file): Problem => ({
      file: files.join(root, file),
      line: FILE_START,
      column: FILE_START,
      rule: CODE_IN_BIN,
      message: `${file} is in ${BIN}/ but is not a command. Put only commands at ${BIN}/<name>.ts and the code that they share in the package own source, in a slice under src/, so that fallow judges it as ordinary code instead of as an entry point that is never reported unused.`,
    })),
  );
});

/** @internal */
export const checkCommandEntries = Effect.fn(function* checkCommandEntries(root: string) {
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
