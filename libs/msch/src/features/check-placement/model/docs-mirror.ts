import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Order, String as Str, pipe } from "effect";

import { positionOf } from "#/shared/lib/text-position.ts";
import { readManifest } from "#/shared/package/index.ts";
import { workspaceDirectories } from "#/shared/workspace/index.ts";

/**
 * Rule name under which documents that list other workspaces are reported.
 * @hime5 msch.docs-mirror.rule
 */
const RULE: RuleName = "docs-mirror";

/**
 * Documentation files checked for copies of the workspace list.
 * @hime5 msch.docs-mirror.doc-pattern
 */
const DOC = /(?:^|\/)(?:README|AGENTS|ARCHITECTURE|CLAUDE|SKILL)\.md$/u;

/**
 * Number of other workspaces a document may name before it counts as a copy of the list.
 * @hime5 msch.docs-mirror.mirror-limit
 */
const MIRROR_LIMIT = 3;

/**
 * How many manifests and documents are read at once.
 * @hime5 msch.docs-mirror.read-concurrency
 */
const READ_CONCURRENCY = 16;

/** A workspace's directory and the names a document may use for it. */
interface Workspace {
  readonly directory: string;
  readonly names: readonly string[];
}

/** Where in a document a workspace is first named. */
interface Mention {
  readonly directory: string;
  readonly offset: number;
}

/**
 * Regular expression characters escaped when a workspace name is searched for.
 * @hime5 msch.docs-mirror.special-characters
 */
const SPECIAL = /[$()*+.?[\\\]^{|}]/gu;

/**
 * Lookbehind that keeps a name from matching inside a longer word or path.
 * @hime5 msch.docs-mirror.before-boundary
 */
const BEFORE = String.raw`(?<![\w@/.-])`;

/**
 * Lookahead that keeps a name from matching the start of a longer word.
 * @hime5 msch.docs-mirror.after-boundary
 */
const AFTER = String.raw`(?![\w@.-])`;

/** Builds a pattern that finds a workspace name as a standalone word. */
const patternOf = (name: string): RegExp =>
  new RegExp(`${BEFORE}${Str.replaceAll(SPECIAL, String.raw`\$&`)(name)}${AFTER}`, "u");

/** Orders mentions by their position in the document. */
const byOffset = Order.mapInput(Order.Number, (mention: Mention) => mention.offset);

/** Finds the first place a document names one workspace by a given name. */
const mentionOf =
  (source: string, directory: string) =>
  (name: string): readonly Mention[] =>
    pipe(
      Option.fromNullishOr(patternOf(name).exec(source)),
      Option.map(({ index }) => ({ directory, offset: index })),
      Option.toArray,
    );

/** Finds the earliest place a document names a workspace by any of its names. */
const firstMention = (source: string, workspace: Workspace): Option.Option<Mention> => {
  const mentions = pipe(workspace.names, Arr.flatMap(mentionOf(source, workspace.directory)));
  return Arr.head(Arr.sort(mentions, byOffset));
};

/** Tells whether a document lives inside a workspace. */
const ownerOf =
  (doc: string) =>
  (workspace: Workspace): boolean =>
    Str.startsWith(`${workspace.directory}/`)(doc);

/** Lists the directories of mentioned workspaces for the problem message. */
const describe = (mentions: readonly Mention[]): string =>
  pipe(
    mentions,
    Arr.map(({ directory }) => `\`${directory}\``),
    Arr.join(", "),
  );

/**
 * Reports a document that names enough other workspaces to be a stale copy of the list, at the
 * first mention.
 */
const problemFor = (
  file: string,
  source: string,
  mentions: readonly Mention[],
): readonly Problem[] =>
  pipe(
    Arr.head(mentions),
    Option.filter(() => mentions.length >= MIRROR_LIMIT),
    Option.map(({ offset }): Problem => {
      const { line, column } = positionOf(source)(offset);
      return {
        file,
        line,
        column,
        rule: RULE,
        message: `names ${String(mentions.length)} other workspaces (${describe(mentions)}). The workspace list and each package.json already declare them, so this copy goes stale. Point at the declaration instead of listing it.`,
      };
    }),
    Option.toArray,
  );

/** Workspaces other than the one that holds the document. */
const othersIn = (doc: string, workspaces: readonly Workspace[]): readonly Workspace[] =>
  pipe(
    workspaces,
    Arr.filter((workspace) => !ownerOf(doc)(workspace)),
  );

/** Checks one document against every workspace that does not own it. */
const problemIn =
  (workspaces: readonly Workspace[]) =>
  (doc: string, file: string, source: string): readonly Problem[] => {
    const mentions = pipe(
      othersIn(doc, workspaces),
      Arr.flatMap((workspace) => Option.toArray(firstMention(source, workspace))),
    );
    return problemFor(file, source, Arr.sort(mentions, byOffset));
  };

/** Reads every workspace with its directory and package name. */
const workspacesOf = Effect.fn("workspacesOf")(function* workspacesOf(root: string) {
  const files = yield* RepositoryFiles;
  const directories = yield* workspaceDirectories(root);
  return yield* Effect.forEach(
    directories,
    (directory) =>
      readManifest(files.join(root, directory)).pipe(
        Effect.map((manifest): Workspace => ({
          directory,
          names: [
            directory,
            ...pipe(
              manifest,
              Option.flatMap(({ name }) => Option.fromUndefinedOr(name)),
              Option.toArray,
            ),
          ],
        })),
      ),
    { concurrency: READ_CONCURRENCY },
  );
});

/**
 * Reports documentation that repeats the workspace list instead of pointing at its declaration.
 * @internal
 */
export const checkDocsMirror = Effect.fn("checkDocsMirror")(function* checkDocsMirror(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const workspaces = yield* workspacesOf(root);
  const listed = yield* files.listedFiles(root);
  const found = yield* Effect.forEach(
    pipe(
      listed,
      Arr.filter((name) => DOC.test(name)),
    ),
    (doc) => {
      const file = files.join(root, doc);
      return files.readFile(file).pipe(
        Effect.map((source) =>
          Option.match(source, {
            onNone: () => [],
            onSome: (text) => problemIn(workspaces)(doc, file, text),
          }),
        ),
      );
    },
    { concurrency: READ_CONCURRENCY },
  );
  return Arr.flatten(found);
});
