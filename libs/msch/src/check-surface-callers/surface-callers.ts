import { binEntriesOf } from "@r_masseater/node-repo/kestrion";
import type { PackageJson } from "@r_masseater/node-repo/kestrion";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, String as Str, pipe } from "effect";

import { readManifest } from "#/package/index.ts";
import { problemAtIndex } from "#/text-position.ts";
import { workspaceDirectories } from "#/workspace/index.ts";

import { isTest, ownTexts, textsUnder } from "./caller-texts.ts";
import type { TextFile } from "./caller-texts.ts";
import { exportProblems } from "./export-callers.ts";

/** @hime5 msch.surface-callers.command-rule */
const COMMAND_RULE: RuleName = "uncalled-command";

/** @hime5 msch.surface-callers.flag-rule */
const FLAG_RULE: RuleName = "uncalled-flag";

/** @hime5 msch.surface-callers.read-concurrency */
const READ_CONCURRENCY = 64;

/** @hime5 msch.surface-callers.separator */
const SEPARATOR = "/";

/** @hime5 msch.surface-callers.start */
const START = 0;

/** @hime5 msch.surface-callers.name-group */
const NAME_GROUP = "name";

/** @hime5 msch.surface-callers.source */
const SOURCE = /\.[cm]?tsx?$/u;

/** @hime5 msch.surface-callers.declared-command */
const DECLARED_COMMAND = /\bCommand\.make\(\s*["'](?<name>[a-z][a-z0-9-]*)["']/gu;

/** @hime5 msch.surface-callers.declared-flag */
const DECLARED_FLAG = /\bFlag\.[A-Z]\w*\(\s*["'](?<name>[a-z][a-z0-9-]*)["']/gu;

/** @hime5 msch.surface-callers.run-commands */
const RUN_COMMANDS = [
  /\bCommand\.run\(\s*(?<name>[A-Za-z_$][\w$]*)/gu,
  /\b(?<name>[A-Za-z_$][\w$]*)\.pipe\(\s*Command\.run\(/gu,
];

/** @hime5 msch.surface-callers.installed-skills */
const INSTALLED_SKILLS = ".agents/skills";

/** @hime5 msch.surface-callers.command-file */
const COMMAND_FILE = /^bin\/(?<name>[^/.]+)\.[cm]?ts$/u;

/** @hime5 msch.surface-callers.safe-name */
const SAFE_NAME = /^[a-z][a-z0-9-]*$/u;

/** @hime5 msch.surface-callers.command-message */
const COMMAND_MESSAGE =
  "is declared, and no task, workflow, hook or skill runs it. Every name that a caller outside a package can use exists only while something uses it. Delete the command, or run it from what needs it.";

/** @hime5 msch.surface-callers.flag-message */
const FLAG_MESSAGE =
  "is declared, and no task, workflow, hook or skill passes it. Every name that a caller outside a package can use exists only while something uses it. Delete the flag, or pass it from what needs it.";

/** @hime5 msch.surface-callers.declared */
interface Declared {
  readonly name: string;
  readonly index: number;
  readonly source: TextFile;
}

/** @hime5 msch.surface-callers.workspace */
interface Workspace {
  readonly directory: string;
  readonly manifest: PackageJson;
}

/**
 * @hime5 msch.surface-callers.reach
 * @internal
 */
export type Reach = "repository" | "published";

const reachOf = ({ manifest }: Workspace): Reach => {
  if (manifest.private === true) {
    return "repository";
  }
  return "published";
};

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

const isRoot = ({ index, source }: Declared): boolean =>
  pipe(
    runIn(source),
    Arr.some((binding) =>
      new RegExp(`\\b${binding}\\s*=\\s*$`, "u").test(Str.slice(START, index)(source.text)),
    ),
  );

const elsewhere =
  (corpus: readonly TextFile[]) =>
  ({ source }: Declared): readonly TextFile[] =>
    pipe(
      corpus,
      Arr.filter((text) => text.file !== source.file && !isTest(text)),
    );

const passesFlag = (declared: Declared): ((file: TextFile) => boolean) => {
  const passed = new RegExp(`--${declared.name}(?![\\w-])`, "u");
  return ({ text }) => passed.test(text);
};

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

/** @hime5 msch.surface-callers.uncalled */
interface Uncalled {
  readonly rule: RuleName;
  readonly pattern: RegExp;
  readonly skipped: readonly string[];
  readonly message: string;
  readonly root: (declared: Declared) => boolean;
  readonly label: (name: string) => string;
  readonly calls: (declared: Declared) => (file: TextFile) => boolean;
}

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

/** @internal */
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

/** @internal */
export const checkSurfaceCallers = Effect.fn("checkSurfaceCallers")(function* checkSurfaceCallers(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const skills = yield* textsUnder(files.join(root, INSTALLED_SKILLS), INSTALLED_SKILLS);
  return yield* surfaceProblems(root, { reach: "repository", callers: skills });
});
