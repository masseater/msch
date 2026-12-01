import {
  PACKAGE_JSON_FILE,
  binEntriesOf,
  exportEntriesOf,
} from "@r_masseater/masseater-utils/kestrion";
import type { PackageJson } from "@r_masseater/masseater-utils/kestrion";
import {
  Array as Arr,
  Effect,
  Option,
  Predicate,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";

import { readManifest } from "#/entities/package/index.ts";
import { workspaceDirectories } from "#/entities/workspace/index.ts";
import type { Problem, RuleName } from "#/shared/lib/problem.ts";
import { problemInFile } from "#/shared/lib/problem.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";
import { problemAtIndex } from "#/shared/lib/text-position.ts";

import { ownTexts } from "./caller-texts.ts";
import type { TextFile } from "./caller-texts.ts";

const EXPORT_RULE: RuleName = "uncalled-export";
const COMMAND_RULE: RuleName = "uncalled-command";
const FLAG_RULE: RuleName = "uncalled-flag";
const READ_CONCURRENCY = 64;
const SEPARATOR = "/";
const START = 0;
const ROOT_SUBPATH = ".";
const MANIFEST_SUBPATH = "./package.json";
const WILDCARD = "*";
const QUOTES = ['"', "'", "`", "\\"];
const NAME_GROUP = "name";
const MANIFEST = /(?:^|\/)package\.json$/u;
const SOURCE = /\.[cm]?tsx?$/u;
const DECLARED_COMMAND = /\bCommand\.make\(\s*["'](?<name>[a-z][a-z0-9-]*)["']/gu;
const DECLARED_FLAG = /\bFlag\.[A-Z]\w*\(\s*["'](?<name>[a-z][a-z0-9-]*)["']/gu;
const COMMAND_FILE = /^bin\/(?<name>[^/.]+)\.[cm]?ts$/u;
const SAFE_NAME = /^[a-z][a-z0-9-]*$/u;

const EXPORT_MESSAGE =
  "is exported, and nothing imports it. Every name that code outside a package can use exists only while something uses it, and fallow never reports what an entry exports as unused. Delete the subpath, or import it from the code that needs it.";
const COMMAND_MESSAGE =
  "is declared, and no task, workflow, hook or skill runs it. Every name that a caller outside a package can use exists only while something uses it. Delete the command, or run it from what needs it.";
const FLAG_MESSAGE =
  "is declared, and no task, workflow, hook or skill passes it. Every name that a caller outside a package can use exists only while something uses it. Delete the flag, or pass it from what needs it.";

interface Declared {
  readonly name: string;
  readonly index: number;
  readonly source: TextFile;
}

interface Workspace {
  readonly directory: string;
  readonly manifest: PackageJson;
}

/** @internal */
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

const specifiersOf = ({ name, exports }: PackageJson): readonly string[] =>
  pipe(
    Option.fromUndefinedOr(name),
    Option.filter(() => Predicate.isNotUndefined(exports)),
    Option.map((own) =>
      pipe(
        exportEntriesOf(exports),
        Arr.map(([subpath]) => subpath),
        Arr.filter((subpath) => subpath !== MANIFEST_SUBPATH && !Str.includes(WILDCARD)(subpath)),
        Arr.map((subpath) => Str.replace(ROOT_SUBPATH, own)(subpath)),
      ),
    ),
    Option.getOrElse((): readonly string[] => []),
  );

const imports =
  (specifier: string) =>
  ({ text }: TextFile): boolean =>
    pipe(
      QUOTES,
      Arr.some((quote) => Str.includes(`${specifier}${quote}`)(text)),
    );

const exportProblems =
  (root: string, join: (...segments: readonly string[]) => string, corpus: readonly TextFile[]) =>
  ({ directory, manifest }: Workspace): readonly Problem[] => {
    const importersOf = (specifier: string): readonly TextFile[] =>
      pipe(
        corpus,
        Arr.filter(({ file }) => specifier !== manifest.name || !MANIFEST.test(file)),
      );
    return pipe(
      specifiersOf(manifest),
      Arr.filter((specifier) => !pipe(importersOf(specifier), Arr.some(imports(specifier)))),
      Arr.map((specifier) =>
        problemInFile(EXPORT_RULE)(
          join(root, directory, PACKAGE_JSON_FILE),
          `${specifier} ${EXPORT_MESSAGE}`,
        ),
      ),
    );
  };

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

const elsewhere =
  (corpus: readonly TextFile[]) =>
  ({ source }: Declared): readonly TextFile[] =>
    pipe(
      corpus,
      Arr.filter(({ file }) => file !== source.file),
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

interface Uncalled {
  readonly rule: RuleName;
  readonly pattern: RegExp;
  readonly skipped: readonly string[];
  readonly message: string;
  readonly label: (name: string) => string;
  readonly calls: (declared: Declared) => (file: TextFile) => boolean;
}

const uncalledIn =
  (root: string, join: (...segments: readonly string[]) => string, corpus: readonly TextFile[]) =>
  (sources: readonly TextFile[], kind: Uncalled): readonly Problem[] =>
    pipe(
      sources,
      Arr.flatMap(declaredIn(kind.pattern)),
      Arr.filter(({ name }) => !Arr.contains(kind.skipped, name)),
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
      Arr.filter(({ file }) => Str.startsWith(prefix)(file) && SOURCE.test(file)),
    );
    const uncalled = uncalledIn(root, join, corpus);
    const commands = uncalled(sources, {
      rule: COMMAND_RULE,
      pattern: DECLARED_COMMAND,
      skipped: bins,
      message: COMMAND_MESSAGE,
      label: (name) => `The command ${name}`,
      calls: runsCommand(bins),
    });
    const flags = uncalled(sources, {
      rule: FLAG_RULE,
      pattern: DECLARED_FLAG,
      skipped: [],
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
    ...pipe(workspaces, Arr.flatMap(exportProblems(root, files.join, corpus))),
    ...pipe(workspaces, Arr.flatMap(commandProblems(root, files.join, corpus))),
  ];
});

/** @internal */
export const checkSurfaceCallers = Effect.fn("checkSurfaceCallers")(function* checkSurfaceCallers(
  root: string,
) {
  return yield* surfaceProblems(root, { reach: "repository", callers: [] });
});
