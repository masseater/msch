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

import { SUPPRESSION, SUPPRESSION_MESSAGE } from "#/shared/lib/comment-directives.ts";
import { problemAtIndex } from "#/shared/lib/text-position.ts";

import { commentsWith, loadGrammars } from "./comment-readers.ts";
import type { FoundComment } from "./found-comment.ts";
import { readerOf } from "./reader-of.ts";
import { scannedFiles } from "./scanned-files.ts";
import type { Listed } from "./scanned-files.ts";

/** @hime5 msch.comments.rule Rule name of a finding for a comment the repository does not allow. */
const RULE: RuleName = "comment";

/** @hime5 msch.comments.suppression-rule Rule name of a finding for a lint suppression comment. */
const SUPPRESSION_RULE: RuleName = "suppression";

/** @hime5 msch.comments.unused-rule Rule name of a finding for an allowed comment pattern that nothing matches. */
const UNUSED_RULE: RuleName = "unused-comment-allowance";

/** @hime5 msch.comments.config-file Root config file that holds the allowed comment patterns. */
const CONFIG_FILE = "vite.config.ts";

/** @hime5 msch.comments.read-concurrency How many files are read and scanned for comments at once. */
const READ_CONCURRENCY = 64;

/** @hime5 msch.comments.start Offset of the start of a file. */
const START = 0;

/** @hime5 msch.comments.doc-opening Opening of a JSDoc block, the only comment form that may carry an allowed tag. */
const DOC_OPENING = "/**";

/** @hime5 msch.comments.doc-margin JSDoc delimiters and the asterisks that open its lines, stripped to get the tag text. */
const DOC_MARGIN = /^\/\*\*|\*\/$|^\s*\*(?!\/)/gmu;

/** @hime5 msch.comments.delimiters Comment markers of the supported languages, stripped to get the comment's text. */
const DELIMITERS = /^(?:\/\/|\/\*|<!--|<#|#|--)|(?:\*\/|-->|#>)$/gu;

/** @hime5 msch.comments.message Explanation shown for a banned comment, telling where its content belongs instead. */
const MESSAGE =
  "Comments are not written in this repository. Say it with names and types in the code, put the reason in the commit message, and delete the comment.";

const Entries = Schema.Array(Schema.String);

const CommentSettings = Schema.Struct({ tags: Entries, allow: Entries });

const RootConfig = Schema.Struct({ comments: Schema.optional(CommentSettings) });

type RootConfigType = typeof RootConfig.Type;

type RootSettings = typeof CommentSettings.Type;

/** @hime5 msch.comments.no-settings Settings used when the root config is missing or sets none: every comment is banned. */
const NO_SETTINGS: RootSettings = { tags: [], allow: [] };

const taggedError = Schema.TaggedError;

class CommentConfigUnreadable extends taggedError<
  CommentConfigUnreadable,
  { readonly brand: unique symbol }
>()("CommentConfigUnreadable", { file: Schema.String }) {}

const valueOf = (text: string): string => Str.replaceAll(DELIMITERS, "")(text);

const isSuppression = (comment: FoundComment): boolean => SUPPRESSION.test(comment.text);

const taggedText = (tags: readonly string[]): Option.Option<RegExp> =>
  Arr.match(tags, {
    onEmpty: () => Option.none(),
    onNonEmpty: (names) =>
      Option.some(
        new RegExp(
          `^(?:@(?:${Arr.join(names, "|")})(?![\\w-])(?:(?<=\\S)@|[^@\`]|\`[^\`]*\`)*)+$`,
          "u",
        ),
      ),
  });

const isTagDoc =
  (tagged: Option.Option<RegExp>) =>
  ({ text }: FoundComment): boolean =>
    Str.startsWith(DOC_OPENING)(text) &&
    Option.exists(tagged, (pattern) =>
      pattern.test(Str.trim(Str.replaceAll(DOC_MARGIN, "")(text))),
    );

const isAllowed =
  ({ patterns, tagged }: Allowing) =>
  (comment: FoundComment): boolean =>
    !isSuppression(comment) &&
    (Option.exists(patterns, (pattern) => pattern.test(valueOf(comment.text))) ||
      isTagDoc(tagged)(comment));

interface Scanned {
  readonly problems: readonly Problem[];
  readonly used: readonly number[];
}

/** @hime5 msch.comments.nothing Scan result of a file without findings or used patterns. */
const NOTHING: Scanned = { problems: [], used: [] };

const unusedMessage = (entry: string): string =>
  `allows the comment pattern \`${entry}\`, but no comment in the repository matches it. Delete the entry and add it back when a comment needs it.`;

const problemOf =
  (file: string, source: string) =>
  (comment: FoundComment): Problem =>
    Match.value(isSuppression(comment)).pipe(
      Match.when(true, () =>
        problemAtIndex(SUPPRESSION_RULE)(file, source)(comment.index, SUPPRESSION_MESSAGE),
      ),
      Match.orElse(() => problemAtIndex(RULE)(file, source)(comment.index, MESSAGE)),
    );

const settingsOf = ({ comments }: RootConfigType): RootSettings =>
  Option.getOrElse(Option.fromUndefinedOr(comments), () => NO_SETTINGS);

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

const patternOf = (entries: readonly string[]): RegExp =>
  new RegExp(String.raw`^\s?(?:${Arr.join(entries, "|")})`, "u");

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

const entryOffset = (source: string, entry: string): Option.Option<number> =>
  Str.indexOf(entry)(source);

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
      Option.map(entryOffset(source, entry), (offset) =>
        problemAtIndex(UNUSED_RULE)(file, source)(offset, unusedMessage(entry)),
      ),
    ),
    Arr.getSomes,
  );
});

interface Allowing {
  readonly patterns: Option.Option<RegExp>;
  readonly tagged: Option.Option<RegExp>;
}

interface Scanning {
  readonly allowing: Allowing;
  readonly allowances: readonly RegExp[];
  readonly comments: ReturnType<typeof commentsWith>;
}

const scanFile =
  ({ allowing, allowances, comments }: Scanning) =>
  ({ name, file }: Listed, source: string): Effect.Effect<Scanned> => {
    const kept = Predicate.not(isAllowed(allowing));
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

/** @internal */
export const checkComments = Effect.fn("checkComments")(function* checkComments(root: string) {
  const files = yield* RepositoryFiles;
  const settings = yield* rootSettings(root);
  const scanned = yield* scannedFiles(root);
  const grammars = yield* loadGrammars();
  const scan = scanFile({
    allowing: {
      patterns: Arr.match(settings.allow, {
        onEmpty: () => Option.none(),
        onNonEmpty: (entries) => Option.some(patternOf(entries)),
      }),
      tagged: taggedText(settings.tags),
    },
    allowances: pipe(
      settings.allow,
      Arr.map((entry) => patternOf([entry])),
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
