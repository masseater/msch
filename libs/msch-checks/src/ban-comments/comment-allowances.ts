import { isPlainRecord } from "@r_masseater/msch-workspace/merge-value";
import { matcher } from "@r_masseater/quinvaro/glob";
import { parse as parseJsdoc } from "comment-parser";
import type { Block, Line, Spec } from "comment-parser";
import {
  Array as Arr,
  Option,
  Predicate,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";
import { valid as validVersion } from "semver";
import { parse as parseYaml } from "yaml";

import { PLACES } from "./declaration-places.ts";
import type { FoundComment } from "./found-comment.ts";

/** @hime5 msch.comment-allowances.patterns */
const Patterns = Schema.Array(Schema.String);

/** @hime5 msch.comment-allowances.placement */
const Placement = {
  files: Patterns,
  above: Schema.optional(Schema.Literals(PLACES)),
  after: Schema.optional(Schema.String),
  within: Schema.optional(Patterns),
};

/** @hime5 msch.comment-allowances.tag-value-kind */
export const TagValueKind = Schema.Enum({
  id: "id",
  text: "text",
} as const);

/** @hime5 msch.comment-allowances.tag-value */
const TagValue = Schema.Union([TagValueKind, Schema.Array(Schema.String)]);

/** @hime5 msch.comment-allowances.tag-allowance */
const TagAllowance = Schema.Struct({
  ...Placement,
  tag: Schema.String,
  value: Schema.optional(TagValue),
});

/** @hime5 msch.comment-allowances.text-allowance */
const TextAllowance = Schema.Struct({ ...Placement, text: Schema.String });

/** @hime5 msch.comment-allowances.field-allowance */
const FieldAllowance = Schema.Struct({ ...Placement, field: Schema.String });

/** @hime5 msch.comment-allowances.version-allowance */
const VersionAllowance = Schema.Struct({ ...Placement, version: Schema.Literal(true) });

/** @hime5 msch.comment-allowances.hashbang-allowance */
const HashbangAllowance = Schema.Struct({ files: Patterns, hashbang: Schema.Literal(true) });

/** @hime5 msch.comment-allowances.comment-allowance */
export const CommentAllowance = Schema.Union([
  TagAllowance,
  TextAllowance,
  FieldAllowance,
  VersionAllowance,
  HashbangAllowance,
]);

export type Allowance = typeof CommentAllowance.Type;

type TagAllowanceType = typeof TagAllowance.Type;

/** @hime5 msch.comment-allowances.located */
export interface Located {
  readonly name: string;
  readonly comment: FoundComment;
}

/** @hime5 msch.comment-allowances.tag-mark */
const TAG_MARK = "@";

/** @hime5 msch.comment-allowances.inline-tag-mark */
const INLINE_TAG_MARK = ` ${TAG_MARK}`;

/** @hime5 msch.comment-allowances.jsdoc-open */
const JSDOC_OPEN = "/**";

/** @hime5 msch.comment-allowances.one-block */
const ONE_BLOCK = 1;

/** @hime5 msch.comment-allowances.one-field */
const ONE_FIELD = 1;

const holdsWhenSet = <Value>(value: Value | undefined, holds: (set: Value) => boolean): boolean =>
  Option.match(Option.fromUndefinedOr(value), { onNone: () => true, onSome: holds });

const isTagAllowance = (allowance: Allowance): allowance is TagAllowanceType => "tag" in allowance;

const isPlaced =
  (allowance: Allowance) =>
  ({ comment }: Located): boolean => {
    if ("hashbang" in allowance) {
      return comment.hashbang;
    }
    const { above, after, within } = allowance;
    return (
      holdsWhenSet(above, (place) => pipe(comment.places, Arr.contains(place))) &&
      holdsWhenSet(after, (key) => Option.contains(Arr.last(comment.path), key)) &&
      holdsWhenSet(within, (keys) =>
        Option.exists(Arr.head(comment.path), (key) => pipe(keys, Arr.contains(key))),
      )
    );
  };

/** @hime5 msch.comment-allowances.file-matchers */
const FILE_MATCHERS = new WeakMap<readonly string[], (name: string) => boolean>();

const isInFiles =
  (allowance: Allowance) =>
  ({ name }: Located): boolean =>
    FILE_MATCHERS.getOrInsertComputed(allowance.files, matcher)(name);

const fieldOf = (body: string): Option.Option<readonly [string, unknown]> =>
  pipe(
    Option.liftThrowable(() => parseYaml(body) as unknown)(),
    Option.filter(isPlainRecord),
    Option.map(Rec.toEntries),
    Option.filter((entries) => entries.length === ONE_FIELD),
    Option.flatMap(Arr.head),
  );

const hasField = (field: string, body: string): boolean =>
  Option.exists(
    fieldOf(body),
    ([key, value]) => key === field && Predicate.isString(value) && Str.isNonEmpty(Str.trim(value)),
  );

const hasContent =
  (allowance: Allowance) =>
  ({ comment }: Located): boolean => {
    const body = Str.trim(comment.body);
    if ("text" in allowance) {
      return body === allowance.text;
    }
    if ("field" in allowance) {
      return hasField(allowance.field, comment.body);
    }
    if ("version" in allowance) {
      return validVersion(body) !== null;
    }
    return "hashbang" in allowance;
  };

const allowsWhole =
  (allowance: Allowance) =>
  (located: Located): boolean =>
    !isTagAllowance(allowance) &&
    isInFiles(allowance)(located) &&
    isPlaced(allowance)(located) &&
    hasContent(allowance)(located);

const isCleanTag = (spec: Spec): boolean =>
  Str.isEmpty(spec.type) && !spec.optional && Arr.isReadonlyArrayEmpty(spec.problems);

const hasSingleLineText = (spec: Spec): boolean =>
  Str.isNonEmpty(spec.name) &&
  !Str.startsWith(TAG_MARK)(spec.name) &&
  !Str.startsWith(TAG_MARK)(spec.description) &&
  !Str.includes(INLINE_TAG_MARK)(spec.description);

const hasValue = ({ value }: TagAllowanceType, spec: Spec): boolean =>
  Option.match(Option.fromUndefinedOr(value), {
    onNone: () => Str.isEmpty(spec.name) && Str.isEmpty(spec.description),
    onSome: (expected) => {
      if (expected === TagValueKind.enums.id) {
        return (
          Str.isEmpty(spec.description) &&
          Str.isNonEmpty(spec.name) &&
          !Str.startsWith(TAG_MARK)(spec.name)
        );
      }
      if (expected === TagValueKind.enums.text) {
        return hasSingleLineText(spec);
      }
      return Str.isEmpty(spec.description) && pipe(expected, Arr.contains(spec.name));
    },
  });

const tagAllowances =
  (allowances: readonly Allowance[], located: Located) =>
  (spec: Spec): readonly number[] =>
    pipe(
      allowances,
      Arr.map((allowance, index) => [allowance, index] as const),
      Arr.filter(
        ([allowance]) =>
          isTagAllowance(allowance) &&
          allowance.tag === spec.tag &&
          hasValue(allowance, spec) &&
          isInFiles(allowance)(located) &&
          isPlaced(allowance)(located),
      ),
      Arr.map(([, index]) => index),
    );

const isBlockLine = ({ tokens }: Line): boolean =>
  tokens.delimiter === JSDOC_OPEN || Str.isNonEmpty(tokens.tag) || Str.isNonEmpty(tokens.end);

const isTagBlock = (block: Block): boolean =>
  Str.isEmpty(block.description) &&
  Arr.isReadonlyArrayEmpty(block.problems) &&
  Arr.isReadonlyArrayNonEmpty(block.tags) &&
  pipe(block.source, Arr.every(isBlockLine)) &&
  pipe(block.tags, Arr.every(isCleanTag)) &&
  pipe(
    block.tags,
    Arr.map(({ tag }) => tag),
    Arr.dedupe,
  ).length === block.tags.length;

const tagBlockOf = (text: string): Option.Option<Block> =>
  pipe(
    Option.liftThrowable(() => parseJsdoc(text))(),
    Option.filter((blocks) => blocks.length === ONE_BLOCK),
    Option.flatMap(Arr.head),
    Option.filter(isTagBlock),
  );

const blockAllowances = (allowances: readonly Allowance[], located: Located): readonly number[] =>
  pipe(
    tagBlockOf(located.comment.text),
    Option.map(({ tags }) => pipe(tags, Arr.map(tagAllowances(allowances, located)))),
    Option.filter(Arr.every(Arr.isReadonlyArrayNonEmpty)),
    Option.match({ onNone: () => [], onSome: Arr.flatten }),
  );

export const matched = (allowances: readonly Allowance[], located: Located): readonly number[] => [
  ...pipe(
    allowances,
    Arr.map((allowance, index) => [allowance, index] as const),
    Arr.filter(([allowance]) => allowsWhole(allowance)(located)),
    Arr.map(([, index]) => index),
  ),
  ...blockAllowances(allowances, located),
];

export const describeAllowance = (allowance: Allowance): string => {
  if (isTagAllowance(allowance)) {
    return `@${allowance.tag}`;
  }
  if ("text" in allowance) {
    return allowance.text;
  }
  if ("field" in allowance) {
    return `${allowance.field}:`;
  }
  if ("version" in allowance) {
    return "a version";
  }
  return "a hashbang";
};
