import { resolvedViteConfig as resolvedConfig } from "@r_masseater/node-repo/vite-config";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  Array as Arr,
  Effect,
  HashSet,
  Match,
  Option,
  Predicate,
  Schema,
  String as Str,
  pipe,
} from "effect";

import {
  COMMENT_DIRECTIVES,
  SUPPRESSION,
  SUPPRESSION_MESSAGE,
} from "#/shared/lib/comment-directives.ts";
import { problemAtIndex } from "#/shared/lib/text-position.ts";

import { commentsWith, loadGrammars } from "./comment-readers.ts";
import type { FoundComment } from "./found-comment.ts";
import { readerOf } from "./reader-of.ts";
import { scannedFiles } from "./scanned-files.ts";
import type { Listed } from "./scanned-files.ts";

/**
 * Rule name of a finding for a comment the repository does not allow.
 * @hime5 msch.comments.rule
 */
const RULE: RuleName = "comment";

/**
 * Rule name of a finding for a lint suppression comment.
 * @hime5 msch.comments.suppression-rule
 */
const SUPPRESSION_RULE: RuleName = "suppression";

/**
 * Rule name of a finding for an allowed comment pattern that nothing matches.
 * @hime5 msch.comments.unused-rule
 */
const UNUSED_RULE: RuleName = "unused-comment-allowance";

/**
 * Root config file that holds the allowed comment patterns.
 * @hime5 msch.comments.config-file
 */
const CONFIG_FILE = "vite.config.ts";

/**
 * How many files are read and scanned for comments at once.
 * @hime5 msch.comments.read-concurrency
 */
const READ_CONCURRENCY = 64;

/**
 * Offset of the start of a file.
 * @hime5 msch.comments.start
 */
const START = 0;

/**
 * Opening of an interpreter line, which is allowed at the start of a file.
 * @hime5 msch.comments.shebang
 */
const SHEBANG = "#!";

/**
 * Opening of a JSDoc block, allowed when it documents a definition.
 * @hime5 msch.comments.doc-opening
 */
const DOC_OPENING = "/**";

/**
 * Matches a declaration starting right after a comment, so a JSDoc on a definition is kept.
 * @hime5 msch.comments.definition-after
 */
const DEFINITION_AFTER =
  /^\s*(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:async\s+)?(?:abstract\s+)?(?:const|let|var|function|class|interface|type|enum|namespace)\b/u;

/**
 * Matches a line ending in a commit sha or image digest, whose trailing version comment is allowed.
 * @hime5 msch.comments.pin
 */
const PIN = /@(?:[0-9a-f]{40}|sha256:[0-9a-f]{64})\s*$/u;

/**
 * Matches the version text of a comment that labels a pinned sha.
 * @hime5 msch.comments.version
 */
const VERSION = /^\s?v?\d[\w.+-]*$/u;

/**
 * Comment markers of the supported languages, stripped to get the comment's text.
 * @hime5 msch.comments.delimiters
 */
const DELIMITERS = /^(?:\/\/|\/\*|<!--|<#|#|--)|(?:\*\/|-->|#>)$/gu;

/**
 * Explanation shown for a banned comment, telling where its content belongs instead.
 * @hime5 msch.comments.message
 */
const MESSAGE =
  "Comments are not written in this repository. Say it with names and types in the code, put the reason in the commit message, and delete the comment.";

/** List of comment patterns written in the config. */
const Patterns = Schema.Array(Schema.String);

/** Settings of the comment check: the patterns of comments it allows. */
const CommentSettings = Schema.Struct({ allow: Patterns });

/** Part of the msch block of the root config that the comment check reads. */
const MschSettings = Schema.Struct({ comments: Schema.optional(CommentSettings) });

/** Root vite config as far as the comment check reads it. */
const RootConfig = Schema.Struct({
  msch: Schema.optional(MschSettings),
});

/** Decoded value of the root config the comment check reads. */
type RootConfigType = typeof RootConfig.Type;

/** Allowed comment patterns resolved from the root config. */
interface RootSettings {
  readonly allow: readonly string[];
}

/**
 * Settings used when the root config is missing or unreadable: nothing is allowed.
 * @hime5 msch.comments.no-settings
 */
const NO_SETTINGS: RootSettings = { allow: [] };

/** Constructor of tagged error classes for the comment check. */
const taggedError = Schema.TaggedError;

class CommentConfigUnreadable extends taggedError<
  CommentConfigUnreadable,
  { readonly brand: unique symbol }
>()("CommentConfigUnreadable", { file: Schema.String }) {}

/** Text of a comment with its delimiters removed. */
const valueOf = (text: string): string => Str.replaceAll(DELIMITERS, "")(text);

/** Source text on the same line before an offset. */
const lineBefore = (source: string, index: number): string => {
  const lines = pipe(source, Str.slice(START, index), Str.split("\n"));
  return Option.getOrElse(Arr.last(lines), () => "");
};

/** Tells whether a comment labels the version of a sha pinned on its line. */
const isPinVersion = (source: string, { index, text }: FoundComment): boolean =>
  PIN.test(lineBefore(source, index)) && VERSION.test(valueOf(text));

/** Tells whether a comment is the interpreter line at the start of the file. */
const isShebang = ({ index, text }: FoundComment): boolean =>
  index === START && Str.startsWith(SHEBANG)(text);

/** Tells whether a comment turns a lint finding off. */
const isSuppression = (comment: FoundComment): boolean => SUPPRESSION.test(comment.text);

/** Tells whether a comment is a JSDoc block directly above a definition. */
const isDefinitionDoc = (source: string, { index, text }: FoundComment): boolean =>
  Str.startsWith(DOC_OPENING)(text) &&
  DEFINITION_AFTER.test(Str.slice(index + text.length)(source));

/**
 * Decides whether a comment may stay: directives, configured patterns, shebangs, pinned versions
 * and definition docs, but never suppressions.
 */
const isAllowed =
  (source: string, directives: RegExp) =>
  (comment: FoundComment): boolean =>
    !isSuppression(comment) &&
    (isShebang(comment) ||
      directives.test(valueOf(comment.text)) ||
      isPinVersion(source, comment) ||
      isDefinitionDoc(source, comment));

/** Result of scanning one file: its problems and which allowed patterns it used. */
interface Scanned {
  readonly problems: readonly Problem[];
  readonly used: readonly number[];
}

/**
 * Scan result of a file without findings or used patterns.
 * @hime5 msch.comments.nothing
 */
const NOTHING: Scanned = { problems: [], used: [] };

/** Explanation for an allowed pattern that no comment matches. */
const unusedMessage = (entry: string): string =>
  `allows the comment pattern \`${entry}\`, but no comment in the repository matches it. Delete the entry and add it back when a comment needs it.`;

/** Finding for a banned comment, reported as a suppression when it turns a lint rule off. */
const problemOf =
  (file: string, source: string) =>
  (comment: FoundComment): Problem =>
    Match.value(isSuppression(comment)).pipe(
      Match.when(true, () =>
        problemAtIndex(SUPPRESSION_RULE)(file, source)(comment.index, SUPPRESSION_MESSAGE),
      ),
      Match.orElse(() => problemAtIndex(RULE)(file, source)(comment.index, MESSAGE)),
    );

/** Allowed comment patterns read from the decoded root config. */
const settingsOf = ({ msch }: RootConfigType): RootSettings => ({
  allow: pipe(
    Option.fromUndefinedOr(msch),
    Option.flatMap(({ comments }) => Option.fromUndefinedOr(comments)),
    Option.match({ onNone: () => NO_SETTINGS.allow, onSome: ({ allow }) => allow }),
  ),
});

/**
 * Reads the allowed comment patterns from the root vite config, or none when it is missing or
 * unreadable.
 */
const rootSettings = Effect.fn("rootSettings")(function* rootSettings(root: string) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, CONFIG_FILE);
  const exists = yield* files.exists(file);
  if (!exists) {
    return NO_SETTINGS;
  }
  const config = yield* Effect.tryPromise({
    try: () => resolvedConfig(file),
    catch: () => CommentConfigUnreadable.make({ file }),
  }).pipe(Effect.option);
  return pipe(
    config,
    Option.flatMap(Schema.decodeUnknownOption(RootConfig)),
    Option.match({ onNone: () => NO_SETTINGS, onSome: settingsOf }),
  );
});

/** Regular expression matching a comment that starts with any of the given directives. */
const directivePattern = (directives: readonly string[]): RegExp =>
  new RegExp(String.raw`^\s?(?:${Arr.join(directives, "|")})`, "u");

/** Indexes of the allowed patterns that some comment in a file matches. */
const usedAllowances = (
  allowances: readonly RegExp[],
  found: readonly FoundComment[],
): readonly number[] =>
  pipe(
    allowances,
    Arr.map((pattern, index) => [pattern, index] as const),
    Arr.filter(([pattern]) =>
      pipe(
        found,
        Arr.some((comment) => !isSuppression(comment) && pattern.test(valueOf(comment.text))),
      ),
    ),
    Arr.map(([, index]) => index),
  );

/** Position of a pattern entry in the config source, for placing its finding. */
const entryOffset = (source: string, entry: string): number =>
  pipe(
    Str.indexOf(entry)(source),
    Option.getOrElse(() => START),
  );

/** Findings for every allowed pattern that no comment in the repository matched. */
const unusedAllowances = Effect.fn("unusedAllowances")(function* unusedAllowances(
  root: string,
  settings: RootSettings,
  used: HashSet.HashSet<number>,
) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, CONFIG_FILE);
  const text = yield* files.readFile(file);
  const source = Option.getOrElse(text, () => "");
  return pipe(
    settings.allow,
    Arr.filter((_entry, index) => !HashSet.has(used, index)),
    Arr.map((entry) =>
      problemAtIndex(UNUSED_RULE)(file, source)(entryOffset(source, entry), unusedMessage(entry)),
    ),
  );
});

/**
 * What scanning a file needs: the combined allow pattern, each allowance alone and the comment
 * reader.
 */
interface Scanning {
  readonly directives: RegExp;
  readonly allowances: readonly RegExp[];
  readonly comments: ReturnType<typeof commentsWith>;
}

/**
 * Finds the comments of one file and returns the banned ones as problems along with the allowances
 * they used.
 */
const scanFile =
  ({ directives, allowances, comments }: Scanning) =>
  ({ name, file }: Listed, source: string): Effect.Effect<Scanned> => {
    const kept = Predicate.not(isAllowed(source, directives));
    const toProblem = problemOf(file, source);
    return Option.match(readerOf(name)(source), {
      onNone: () => Effect.succeed(NOTHING),
      onSome: (reader) =>
        comments(reader, source).pipe(
          Effect.map((found): Scanned => ({
            problems: pipe(found, Arr.filter(kept), Arr.map(toProblem)),
            used: usedAllowances(allowances, found),
          })),
          Effect.catchTag("CommentsUnreadable", ({ message }) =>
            Effect.succeed({
              problems: [
                problemAtIndex(RULE)(file, source)(
                  START,
                  `msch could not read the comments in this file: ${message}`,
                ),
              ],
              used: [],
            }),
          ),
        ),
    });
  };

/**
 * Reports every comment the repository does not allow, plus allowed patterns that nothing uses.
 * @internal
 */
export const checkComments = Effect.fn("checkComments")(function* checkComments(root: string) {
  const files = yield* RepositoryFiles;
  const settings = yield* rootSettings(root);
  const scanned = yield* scannedFiles(root);
  const grammars = yield* loadGrammars();
  const scan = scanFile({
    directives: directivePattern([...COMMENT_DIRECTIVES, ...settings.allow]),
    allowances: pipe(
      settings.allow,
      Arr.map((entry) => directivePattern([entry])),
    ),
    comments: commentsWith(grammars),
  });
  const found = yield* Effect.forEach(
    scanned,
    (entry) =>
      files.readFile(entry.file).pipe(
        Effect.flatMap(
          Option.match({
            onNone: () => Effect.succeed(NOTHING),
            onSome: (source) => scan(entry, source),
          }),
        ),
      ),
    { concurrency: READ_CONCURRENCY },
  );
  const used = HashSet.fromIterable(
    pipe(
      found,
      Arr.flatMap(({ used: indexes }) => indexes),
    ),
  );
  const unused = yield* unusedAllowances(root, settings, used);
  return [
    ...pipe(
      found,
      Arr.flatMap(({ problems }) => problems),
    ),
    ...unused,
  ];
});
