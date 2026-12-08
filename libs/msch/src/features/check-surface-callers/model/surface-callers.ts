import { binEntriesOf } from "@r_masseater/node-repo/kestrion";
import type { PackageJson } from "@r_masseater/node-repo/kestrion";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, String as Str, pipe } from "effect";

import { problemAtIndex } from "#/shared/lib/text-position.ts";
import { readManifest } from "#/shared/package/index.ts";
import { workspaceDirectories } from "#/shared/workspace/index.ts";

import { isTest, ownTexts, textsUnder } from "./caller-texts.ts";
import type { TextFile } from "./caller-texts.ts";
import { exportProblems } from "./export-callers.ts";

/**
 * Rule reported for a CLI command that nothing runs.
 * @hime5 msch.surface-callers.command-rule
 */
const COMMAND_RULE: RuleName = "uncalled-command";

/**
 * Rule reported for a CLI flag that nothing passes.
 * @hime5 msch.surface-callers.flag-rule
 */
const FLAG_RULE: RuleName = "uncalled-flag";

/**
 * How many workspace manifests are read at once.
 * @hime5 msch.surface-callers.read-concurrency
 */
const READ_CONCURRENCY = 64;

/**
 * Path separator joining a workspace directory to the files under it.
 * @hime5 msch.surface-callers.separator
 */
const SEPARATOR = "/";

/**
 * Offset of the beginning of a source text, used when a match has no index.
 * @hime5 msch.surface-callers.start
 */
const START = 0;

/**
 * Capture group holding the command, flag or binding name in every pattern.
 * @hime5 msch.surface-callers.name-group
 */
const NAME_GROUP = "name";

/**
 * Matches TypeScript source files where commands and flags are declared.
 * @hime5 msch.surface-callers.source
 */
const SOURCE = /\.[cm]?tsx?$/u;

/**
 * Finds subcommands declared with Effect CLI and captures their names.
 * @hime5 msch.surface-callers.declared-command
 */
const DECLARED_COMMAND = /\bCommand\.make\(\s*["'](?<name>[a-z][a-z0-9-]*)["']/gu;

/**
 * Finds flags declared with Effect CLI and captures their names.
 * @hime5 msch.surface-callers.declared-flag
 */
const DECLARED_FLAG = /\bFlag\.[A-Z]\w*\(\s*["'](?<name>[a-z][a-z0-9-]*)["']/gu;

/**
 * Finds the bindings handed to Command.run, which are a program's root commands rather than
 * subcommands.
 * @hime5 msch.surface-callers.run-commands
 */
const RUN_COMMANDS = [
  /\bCommand\.run\(\s*(?<name>[A-Za-z_$][\w$]*)/gu,
  /\b(?<name>[A-Za-z_$][\w$]*)\.pipe\(\s*Command\.run\(/gu,
];

/**
 * Directory of installed skills, read as callers that may run commands or pass flags.
 * @hime5 msch.surface-callers.installed-skills
 */
const INSTALLED_SKILLS = ".agents/skills";

/**
 * Matches an entry script under bin and captures the executable name it provides.
 * @hime5 msch.surface-callers.command-file
 */
const COMMAND_FILE = /^bin\/(?<name>[^/.]+)\.[cm]?ts$/u;

/**
 * Executable names plain enough to be put into a regular expression.
 * @hime5 msch.surface-callers.safe-name
 */
const SAFE_NAME = /^[a-z][a-z0-9-]*$/u;

/**
 * Explanation and fix appended to the finding for a command that nothing runs.
 * @hime5 msch.surface-callers.command-message
 */
const COMMAND_MESSAGE =
  "is declared, and no task, workflow, hook or skill runs it. Every name that a caller outside a package can use exists only while something uses it. Delete the command, or run it from what needs it.";

/**
 * Explanation and fix appended to the finding for a flag that nothing passes.
 * @hime5 msch.surface-callers.flag-message
 */
const FLAG_MESSAGE =
  "is declared, and no task, workflow, hook or skill passes it. Every name that a caller outside a package can use exists only while something uses it. Delete the flag, or pass it from what needs it.";

/** A command or flag name found in a source file, with where it was declared. */
interface Declared {
  readonly name: string;
  readonly index: number;
  readonly source: TextFile;
}

/** A workspace directory together with its package manifest. */
interface Workspace {
  readonly directory: string;
  readonly manifest: PackageJson;
}

/**
 * Whether a workspace is private to the repository or published to npm, which decides who its
 * callers are.
 * @internal
 */
export type Reach = "repository" | "published";

/**
 * Classifies a workspace as repository-only when its manifest is private, and as published
 * otherwise.
 */
const reachOf = ({ manifest }: Workspace): Reach => {
  if (manifest.private === true) {
    return "repository";
  }
  return "published";
};

/** Reads the manifest of a workspace directory, if it has one. */
const workspaceOf = Effect.fn("workspaceOf")(function* workspaceOf(
  root: string,
  directory: string,
) {
  const files = yield* RepositoryFiles;
  const manifest = yield* readManifest(files.join(root, directory));
  return pipe(
    manifest,
    Option.map((found): Workspace => ({ directory, manifest: found })),
  );
});

/** Lists every name a declaration pattern finds in a source file. */
const declaredIn =
  (pattern: RegExp) =>
  (source: TextFile): readonly Declared[] =>
    pipe(
      Arr.fromIterable(Str.matchAll(pattern)(source.text)),
      Arr.flatMap((found) =>
        pipe(
          Option.fromUndefinedOr(found.groups),
          Option.flatMap(Rec.get(NAME_GROUP)),
          Option.map((name): Declared => ({ name, index: found.index ?? START, source })),
          Option.toArray,
        ),
      ),
    );

/** Lists the bindings a source file passes to Command.run. */
const runIn = (source: TextFile): readonly string[] =>
  pipe(
    RUN_COMMANDS,
    Arr.flatMap((pattern) => Arr.fromIterable(Str.matchAll(pattern)(source.text))),
    Arr.flatMap((found) =>
      pipe(
        Option.fromUndefinedOr(found.groups),
        Option.flatMap(Rec.get(NAME_GROUP)),
        Option.toArray,
      ),
    ),
  );

/** Tells whether a declared command is bound to a name that is run as a program's root. */
const isRoot = ({ index, source }: Declared): boolean =>
  pipe(
    runIn(source),
    Arr.some((binding) =>
      new RegExp(`\\b${binding}\\s*=\\s*$`, "u").test(Str.slice(START, index)(source.text)),
    ),
  );

/** Texts other than the declaring file and tests, where a real caller must be. */
const elsewhere =
  (corpus: readonly TextFile[]) =>
  ({ source }: Declared): readonly TextFile[] =>
    pipe(
      corpus,
      Arr.filter((text) => text.file !== source.file && !isTest(text)),
    );

/** Tells whether a text passes the declared flag on a command line. */
const passesFlag = (declared: Declared): ((file: TextFile) => boolean) => {
  const passed = new RegExp(`--${declared.name}(?![\\w-])`, "u");
  return ({ text }) => passed.test(text);
};

/** Tells whether a text runs one of the workspace's executables with the declared command. */
const runsCommand =
  (bins: readonly string[]) =>
  (declared: Declared): ((file: TextFile) => boolean) => {
    const runs = pipe(
      bins,
      Arr.map(
        (bin) =>
          new RegExp(
            `(?:^|[^\\w-])${bin}(?:\\.[cm]?ts)?\\s[^\\n]*?(?<![\\w-])${declared.name}(?![\\w-])`,
            "mu",
          ),
      ),
    );
    return ({ text }) =>
      pipe(
        runs,
        Arr.some((run) => run.test(text)),
      );
  };

/** Executable names provided by entry scripts under bin of a workspace. */
const commandFilesIn = (prefix: string, corpus: readonly TextFile[]): readonly string[] =>
  pipe(
    corpus,
    Arr.flatMap(({ file }) =>
      pipe(
        Option.liftPredicate(file, Str.startsWith(prefix)),
        Option.map(Str.slice(prefix.length)),
        Option.flatMap(Str.match(COMMAND_FILE)),
        Option.flatMap((found) => Option.fromUndefinedOr(found.groups)),
        Option.flatMap(Rec.get(NAME_GROUP)),
        Option.toArray,
      ),
    ),
  );

/** How one kind of declared name is found, exempted, labelled and recognized as called. */
interface Uncalled {
  readonly rule: RuleName;
  readonly pattern: RegExp;
  readonly skipped: readonly string[];
  readonly message: string;
  readonly root: (declared: Declared) => boolean;
  readonly label: (name: string) => string;
  readonly calls: (declared: Declared) => (file: TextFile) => boolean;
}

/** Reports every declared name of one kind that no caller outside its file uses. */
const uncalledIn =
  (root: string, join: (...segments: readonly string[]) => string, corpus: readonly TextFile[]) =>
  (sources: readonly TextFile[], kind: Uncalled): readonly Problem[] =>
    pipe(
      sources,
      Arr.flatMap(declaredIn(kind.pattern)),
      Arr.filter((declared) => !Arr.contains(kind.skipped, declared.name) && !kind.root(declared)),
      Arr.filter((declared) => !pipe(elsewhere(corpus)(declared), Arr.some(kind.calls(declared)))),
      Arr.map((declared) =>
        problemAtIndex(kind.rule)(join(root, declared.source.file), declared.source.text)(
          declared.index,
          `${kind.label(declared.name)} ${kind.message}`,
        ),
      ),
    );

/** Reports a workspace's commands that nothing runs and flags that nothing passes. */
const commandProblems =
  (root: string, join: (...segments: readonly string[]) => string, corpus: readonly TextFile[]) =>
  ({ directory, manifest }: Workspace): readonly Problem[] => {
    const prefix = `${directory}${SEPARATOR}`;
    const bins = pipe(
      [
        ...pipe(
          binEntriesOf(manifest),
          Arr.map(([name]) => name),
        ),
        ...commandFilesIn(prefix, corpus),
      ],
      Arr.filter((name) => SAFE_NAME.test(name)),
      Arr.dedupe,
    );
    if (Arr.isReadonlyArrayEmpty(bins)) {
      return [];
    }
    const sources = pipe(
      corpus,
      Arr.filter(
        (text) => Str.startsWith(prefix)(text.file) && SOURCE.test(text.file) && !isTest(text),
      ),
    );
    const uncalled = uncalledIn(root, join, corpus);
    const commands = uncalled(sources, {
      rule: COMMAND_RULE,
      pattern: DECLARED_COMMAND,
      skipped: bins,
      root: isRoot,
      message: COMMAND_MESSAGE,
      label: (name) => `The command ${name}`,
      calls: runsCommand(bins),
    });
    const flags = uncalled(sources, {
      rule: FLAG_RULE,
      pattern: DECLARED_FLAG,
      skipped: [],
      root: () => false,
      message: FLAG_MESSAGE,
      label: (name) => `The flag --${name}`,
      calls: passesFlag,
    });
    return [...commands, ...flags];
  };

/**
 * Reports unused exports, commands and flags of the workspaces of one reach, given the extra caller
 * texts.
 * @internal
 */
export const surfaceProblems = Effect.fn("surfaceProblems")(function* surfaceProblems(
  root: string,
  { reach, callers }: { readonly reach: Reach; readonly callers: readonly TextFile[] },
) {
  const files = yield* RepositoryFiles;
  const directories = yield* workspaceDirectories(root);
  const own = yield* ownTexts(root);
  const corpus = [...own, ...callers];
  const found = yield* Effect.forEach(directories, (directory) => workspaceOf(root, directory), {
    concurrency: READ_CONCURRENCY,
  });
  const workspaces = pipe(
    Arr.getSomes(found),
    Arr.filter((workspace) => reachOf(workspace) === reach),
  );
  return [
    ...pipe(
      workspaces,
      Arr.flatMap((owner) => exportProblems({ root, join: files.join, corpus, owner })),
    ),
    ...pipe(workspaces, Arr.flatMap(commandProblems(root, files.join, corpus))),
  ];
});

/**
 * Reports surface names of repository-only workspaces that no code, task, workflow, hook or
 * installed skill uses.
 * @internal
 */
export const checkSurfaceCallers = Effect.fn("checkSurfaceCallers")(function* checkSurfaceCallers(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const skills = yield* textsUnder(files.join(root, INSTALLED_SKILLS), INSTALLED_SKILLS);
  return yield* surfaceProblems(root, { reach: "repository", callers: skills });
});
