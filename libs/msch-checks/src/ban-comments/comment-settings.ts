import { VITE_CONFIG_FILE } from "@r_masseater/glossary";
import { collectNodes } from "@r_masseater/msch-workspace/config-comments";
import { problemAtIndex } from "@r_masseater/msch-workspace/text-position";
import { viteConfigOf } from "@r_masseater/msch-workspace/vite-config";
import type { problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, HashSet, Option, Schema, pipe } from "effect";
import { parse } from "rolldown/utils";
import type { ESTree } from "rolldown/utils";

import { CommentAllowance, describeAllowance } from "./comment-allowances.ts";
import { DEFAULT_ALLOWANCES } from "./default-allowances.ts";

type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.comments.comment-settings */
export const CommentSettings = Schema.Struct({ allow: Schema.Array(CommentAllowance) });

/** @hime5 msch.comments.msch-settings */
const MschSettings = Schema.Struct({ comments: Schema.optional(CommentSettings) });

/** @hime5 msch.comments.root-config */
const RootConfig = Schema.Struct({ msch: Schema.optional(MschSettings) });

type RootConfigType = typeof RootConfig.Type;

export type RootSettings = typeof CommentSettings.Type;

/** @hime5 msch.comments.no-settings */
const NO_SETTINGS: RootSettings = { allow: DEFAULT_ALLOWANCES };

const taggedError = Schema.TaggedError;

class CommentConfigUnreadable extends taggedError<
  CommentConfigUnreadable,
  { readonly brand: unique symbol }
>()("CommentConfigUnreadable", { file: Schema.String, message: Schema.String }) {}

const settingsOf = ({ msch }: RootConfigType): RootSettings =>
  pipe(
    Option.fromUndefinedOr(msch),
    Option.flatMap(({ comments }) => Option.fromUndefinedOr(comments)),
    Option.getOrElse(() => NO_SETTINGS),
  );

export const rootSettings = Effect.fn(function* rootSettings(root: string) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, VITE_CONFIG_FILE);
  const exists = yield* files.exists(file);
  if (!exists) {
    return NO_SETTINGS;
  }
  const config = yield* viteConfigOf(file).pipe(Effect.option);
  return pipe(
    config,
    Option.flatMap(Schema.decodeUnknownOption(RootConfig)),
    Option.match({ onNone: () => NO_SETTINGS, onSome: settingsOf }),
  );
});

/** @hime5 msch.comments.comments-key */
const COMMENTS_KEY = "comments";

/** @hime5 msch.comments.allow-key */
const ALLOW_KEY = "allow";

/** @hime5 msch.comments.unused-rule */
const UNUSED_RULE: RuleName = "unused-comment-allowance";

const unusedMessage = (entry: string): string =>
  `allows ${entry}, but no comment in the repository matches it in the files and place the entry names. Delete the entry and add it back when a comment needs it.`;

const isAstRecord = Schema.is(Schema.Record(Schema.String, Schema.Unknown));

const isPropertyNamed =
  (name: string) =>
  (value: unknown): value is ESTree.ObjectProperty =>
    isAstRecord(value) &&
    value["type"] === "Property" &&
    isAstRecord(value["key"]) &&
    (value["key"]["name"] === name || value["key"]["value"] === name);

const propertyValues =
  (name: string) =>
  (node: unknown): readonly unknown[] =>
    pipe(
      collectNodes(isPropertyNamed(name))(node),
      Arr.map(({ value }) => value),
    );

const allowElementStarts = (program: ESTree.Program): readonly number[] =>
  pipe(
    propertyValues(COMMENTS_KEY)(program),
    Arr.flatMap(propertyValues(ALLOW_KEY)),
    Arr.filter(
      (value): value is ESTree.ArrayExpression =>
        isAstRecord(value) && value["type"] === "ArrayExpression",
    ),
    Arr.flatMap(({ elements }) =>
      pipe(
        elements,
        Arr.map((element) => Option.fromNullishOr(element).pipe(Option.map(({ start }) => start))),
      ),
    ),
    Arr.getSomes,
  );

const writtenStarts = (source: string): Effect.Effect<readonly number[], CommentConfigUnreadable> =>
  Effect.tryPromise({
    try: () => parse(VITE_CONFIG_FILE, source, { lang: "ts" }),
    catch: (cause) =>
      CommentConfigUnreadable.make({
        file: VITE_CONFIG_FILE,
        message: `${VITE_CONFIG_FILE} does not parse: ${String(cause)}`,
      }),
  }).pipe(Effect.map(({ program }) => allowElementStarts(program)));

export const unusedAllowances = Effect.fn(function* unusedAllowances(
  root: string,
  settings: RootSettings,
  used: HashSet.HashSet<number>,
) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, VITE_CONFIG_FILE);
  const text = yield* files.readFile(file);
  const source = Option.getOrElse(text, () => "");
  const starts = yield* writtenStarts(source);
  const firstWritten = settings.allow.length - starts.length;
  return pipe(
    settings.allow,
    Arr.map((entry, index) => [entry, index] as const),
    Arr.filter(([, index]) => !HashSet.has(used, index)),
    Arr.map(([entry, index]) =>
      Option.map(Arr.get(starts, index - firstWritten), (offset) =>
        problemAtIndex(UNUSED_RULE)(file, source)(offset, unusedMessage(describeAllowance(entry))),
      ),
    ),
    Arr.getSomes,
  );
});
