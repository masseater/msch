import { binEntriesOf } from "@r_masseater/kestrion";
import type { optionalPeerNames } from "@r_masseater/kestrion";
import { problemAtIndex } from "@r_masseater/msch-workspace/text-position";
import { workspaceDirectories } from "@r_masseater/msch-workspace/workspace";
import { readManifest } from "@r_masseater/repo-kit/package-dependencies";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import {
  commandFileNameOf,
  hasBoundedToken,
  isSourceFile,
  isTest,
  ownTexts,
  runsCommand,
  textsUnder,
} from "./caller-texts.ts";
import type { TextFile } from "./caller-texts.ts";
import { SAFE_NAME, declarationsIn, mergeDeclarations } from "./command-declarations.ts";
import type { Declared } from "./command-declarations.ts";
import { exportProblems } from "./export-callers.ts";

type PackageJson = Parameters<typeof optionalPeerNames>[0];
type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.surface-callers.command-rule */
const COMMAND_RULE: RuleName = "uncalled-command";
/** @hime5 msch.surface-callers.flag-rule */
const FLAG_RULE: RuleName = "uncalled-flag";
/** @hime5 msch.surface-callers.read-concurrency */
const READ_CONCURRENCY = 64;
/** @hime5 msch.surface-callers.separator */
const SEPARATOR = "/";
/** @hime5 msch.surface-callers.flag-prefix */
const FLAG_PREFIX = "--";
/** @hime5 msch.surface-callers.installed-skills */
const INSTALLED_SKILLS = ".agents/skills";
/** @hime5 msch.surface-callers.command-message */
const COMMAND_MESSAGE =
  "is declared, and no task, workflow, hook or skill runs it. Every name that a caller outside a package can use exists only while something uses it. Delete the command, or run it from what needs it.";
/** @hime5 msch.surface-callers.flag-message */
const FLAG_MESSAGE =
  "is declared, and no task, workflow, hook or skill passes it. Every name that a caller outside a package can use exists only while something uses it. Delete the flag, or pass it from what needs it.";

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
/** @hime5 msch.surface-callers.caller-context */
interface CallerContext {
  readonly root: string;
  readonly join: (...parts: readonly string[]) => string;
  readonly corpus: readonly TextFile[];
}
/** @hime5 msch.surface-callers.uncalled */
interface Uncalled {
  readonly rule: RuleName;
  readonly skipped: readonly string[];
  readonly message: string;
  readonly label: (name: string) => string;
  readonly calls: (declared: Declared) => (file: TextFile) => boolean;
}

const binsOf = (
  prefix: string,
  manifest: PackageJson,
  corpus: readonly TextFile[],
): readonly string[] => {
  const fromFiles = pipe(
    corpus,
    Arr.filter(({ file }) => Str.startsWith(prefix)(file)),
    Arr.map(({ file }) => commandFileNameOf(Str.slice(prefix.length)(file))),
    Arr.getSomes,
  );
  return pipe(
    [
      ...pipe(
        binEntriesOf(manifest),
        Arr.map(([name]) => name),
      ),
      ...fromFiles,
    ],
    Arr.filter((name) => SAFE_NAME.test(name)),
    Arr.dedupe,
  );
};

const mentionsAny =
  (bins: readonly string[]) =>
  (text: string): boolean =>
    pipe(
      bins,
      Arr.some((bin) => Str.includes(bin)(text)),
    );

const uncalledIn =
  ({ root, join, corpus }: CallerContext) =>
  (declaredList: readonly Declared[], kind: Uncalled): readonly Problem[] =>
    pipe(
      declaredList,
      Arr.filter((declared) => !Arr.contains(kind.skipped, declared.name) && !declared.isRoot),
      Arr.filter(
        (declared) =>
          !pipe(
            corpus,
            Arr.filter((textFile) => textFile.file !== declared.source.file && !isTest(textFile)),
            Arr.some(kind.calls(declared)),
          ),
      ),
      Arr.map((declared) =>
        problemAtIndex(kind.rule)(join(root, declared.source.file), declared.source.text)(
          declared.index,
          `${kind.label(declared.name)} ${kind.message}`,
        ),
      ),
    );

const commandProblems = Effect.fn(function* commandProblems(
  context: CallerContext,
  { directory, manifest }: Workspace,
) {
  const prefix = `${directory}${SEPARATOR}`;
  const bins = binsOf(prefix, manifest, context.corpus);
  if (Arr.isReadonlyArrayEmpty(bins)) {
    return [];
  }
  const sources = pipe(
    context.corpus,
    Arr.filter(
      (textFile) =>
        Str.startsWith(prefix)(textFile.file) && isSourceFile(textFile) && !isTest(textFile),
    ),
  );
  const perSource = yield* Effect.forEach(sources, declarationsIn, {
    concurrency: READ_CONCURRENCY,
  });
  const parsed = mergeDeclarations(perSource);
  const within = (mentions: (text: string) => boolean): CallerContext => ({
    ...context,
    corpus: pipe(
      context.corpus,
      Arr.filter(({ text }) => mentions(text)),
    ),
  });
  return [
    ...uncalledIn(within(mentionsAny(bins)))(parsed.commands, {
      rule: COMMAND_RULE,
      skipped: bins,
      message: COMMAND_MESSAGE,
      label: (name) => `The command ${name}`,
      calls: ({ name }) => runsCommand(bins)(name),
    }),
    ...uncalledIn(within(Str.includes(FLAG_PREFIX)))(parsed.flags, {
      rule: FLAG_RULE,
      skipped: [],
      message: FLAG_MESSAGE,
      label: (name) => `The flag --${name}`,
      calls:
        (declared) =>
        ({ text }): boolean =>
          hasBoundedToken(text, `${FLAG_PREFIX}${declared.name}`, false),
    }),
  ];
});

/** @internal */
export const surfaceProblems = Effect.fn(function* surfaceProblems(
  root: string,
  { reach, callers }: { readonly reach: Reach; readonly callers: readonly TextFile[] },
) {
  const files = yield* RepositoryFiles;
  const directories = yield* workspaceDirectories(root);
  const own = yield* ownTexts(root);
  const context: CallerContext = { root, join: files.join, corpus: [...own, ...callers] };
  const found = yield* Effect.forEach(
    directories,
    (directory) =>
      readManifest(files.join(root, directory)).pipe(
        Effect.map(Option.map((manifest): Workspace => ({ directory, manifest }))),
      ),
    { concurrency: READ_CONCURRENCY },
  );
  const workspaces = pipe(
    Arr.getSomes(found),
    Arr.filter(({ manifest }) => (manifest.private === true) === (reach === "repository")),
  );
  const commandFindings = yield* Effect.forEach(
    workspaces,
    (workspace) => commandProblems(context, workspace),
    { concurrency: READ_CONCURRENCY },
  );
  return [
    ...pipe(
      workspaces,
      Arr.flatMap((owner) =>
        exportProblems({ root, join: files.join, corpus: context.corpus, owner }),
      ),
    ),
    ...Arr.flatten(commandFindings),
  ];
});

/** @internal */
export const checkSurfaceCallers = Effect.fn(function* checkSurfaceCallers(root: string) {
  const files = yield* RepositoryFiles;
  const skills = yield* textsUnder(files.join(root, INSTALLED_SKILLS), INSTALLED_SKILLS);
  return yield* surfaceProblems(root, { reach: "repository", callers: skills });
});
