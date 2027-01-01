import { isPlainRecord } from "@r_masseater/msch-workspace/merge-value";
import { matcher } from "@r_masseater/quinvaro/glob";
import { parse as parseJsdoc } from "comment-parser";
import type { Block, Line, Spec } from "comment-parser";
import { Array as Arr, Option, Predicate, Record as Rec, String as Str, pipe } from "effect";
import { valid as validVersion } from "semver";
import { parse as parseYaml } from "yaml";

import type { PLACES } from "./declaration-places.ts";
import type { FoundComment } from "./found-comment.ts";

/** @hime5 msch.comment-allowances.placement */
interface Placement {
  readonly files: readonly string[];
  readonly above?: (typeof PLACES)[number];
  readonly after?: string;
  readonly within?: readonly string[];
}

/** @hime5 msch.comment-allowances.tag-allowance */
interface TagAllowance extends Placement {
  readonly tag: string;
  readonly value?: "id" | readonly string[];
}

/** @hime5 msch.comment-allowances.allowance */
export type Allowance =
  | TagAllowance
  | (Placement & { readonly text: string })
  | (Placement & { readonly field: string })
  | (Placement & { readonly version: true })
  | { readonly files: readonly string[]; readonly hashbang: true };

/** @hime5 msch.comment-allowances.located */
export interface Located {
  readonly name: string;
  readonly comment: FoundComment;
}

/** @hime5 msch.comment-allowances.tag-mark */
const TAG_MARK = "@";

/** @hime5 msch.comment-allowances.jsdoc-open */
const JSDOC_OPEN = "/**";

/** @hime5 msch.comment-allowances.one-block */
const ONE_BLOCK = 1;

/** @hime5 msch.comment-allowances.one-field */
const ONE_FIELD = 1;

const holdsWhenSet = <Value>(value: Value | undefined, holds: (set: Value) => boolean): boolean =>
  Option.match(Option.fromUndefinedOr(value), { onNone: () => true, onSome: holds });

const isTagAllowance = (allowance: Allowance): allowance is TagAllowance => "tag" in allowance;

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

const hasValue = ({ value }: TagAllowance, spec: Spec): boolean =>
  Option.match(Option.fromUndefinedOr(value), {
    onNone: () => Str.isEmpty(spec.name) && Str.isEmpty(spec.description),
    onSome: (expected) => {
      if (expected === "id") {
        return (
          Str.isEmpty(spec.description) &&
          Str.isNonEmpty(spec.name) &&
          !Str.startsWith(TAG_MARK)(spec.name)
        );
      }
      return Str.isEmpty(spec.description) && pipe(expected, Arr.contains(spec.name));
    },
  });

const allowsTag =
  (allowances: readonly Allowance[], located: Located) =>
  (spec: Spec): boolean =>
    pipe(
      allowances,
      Arr.some(
        (allowance) =>
          isTagAllowance(allowance) &&
          allowance.tag === spec.tag &&
          hasValue(allowance, spec) &&
          isInFiles(allowance)(located) &&
          isPlaced(allowance)(located),
      ),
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

const allowsBlock = (allowances: readonly Allowance[], located: Located): boolean =>
  Option.exists(tagBlockOf(located.comment.text), ({ tags }) =>
    pipe(tags, Arr.every(allowsTag(allowances, located))),
  );

export const isAllowed = (allowances: readonly Allowance[], located: Located): boolean =>
  pipe(
    allowances,
    Arr.some((allowance) => allowsWhole(allowance)(located)),
  ) || allowsBlock(allowances, located);
