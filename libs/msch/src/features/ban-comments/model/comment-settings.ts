import { resolvedViteConfig as resolvedConfig } from "@r_masseater/node-repo/vite-config";
import type { RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, HashSet, Option, Schema, String as Str, pipe } from "effect";

import { problemAtIndex } from "#/shared/lib/text-position.ts";

import { CommentAllowance } from "./comment-allowances.ts";

/** @hime5 msch.comments.config-file */
export const CONFIG_FILE = "vite.config.ts";

const CommentSettings = Schema.Struct({ allow: Schema.Array(CommentAllowance) });

const RootConfig = Schema.Struct({ comments: Schema.optional(CommentSettings) });

type RootConfigType = typeof RootConfig.Type;

export type RootSettings = typeof CommentSettings.Type;

/** @hime5 msch.comments.no-settings */
const NO_SETTINGS: RootSettings = { allow: [] };

const taggedError = Schema.TaggedError;

class CommentConfigUnreadable extends taggedError<
  CommentConfigUnreadable,
  { readonly brand: unique symbol }
>()("CommentConfigUnreadable", { file: Schema.String }) {}

const settingsOf = ({ comments }: RootConfigType): RootSettings =>
  Option.getOrElse(Option.fromUndefinedOr(comments), () => NO_SETTINGS);

export const rootSettings = Effect.fn("rootSettings")(function* rootSettings(root: string) {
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

/** @hime5 msch.comments.unused-rule */
const UNUSED_RULE: RuleName = "unused-comment-allowance";

const unusedMessage = (entry: string): string =>
  `allows the comment \`${entry}\`, but no comment in the repository matches it in the files and place the entry names. Delete the entry and add it back when a comment needs it.`;

const entryOffset = (source: string, entry: string): Option.Option<number> =>
  Str.indexOf(entry)(source);

export const unusedAllowances = Effect.fn("unusedAllowances")(function* unusedAllowances(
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
    Arr.map(({ text: entry }) =>
      Option.map(entryOffset(source, entry), (offset) =>
        problemAtIndex(UNUSED_RULE)(file, source)(offset, unusedMessage(entry)),
      ),
    ),
    Arr.getSomes,
  );
});
