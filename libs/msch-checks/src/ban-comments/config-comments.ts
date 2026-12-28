import {
  collectNodes,
  tomlSourceComments,
  yamlSourceComments,
} from "@r_masseater/msch-workspace/config-comments";
import { isPlainRecord } from "@r_masseater/msch-workspace/merge-value";
import { DockerfileParser } from "dockerfile-ast";
import { Array as Arr, Predicate, pipe } from "effect";
import { parse as parseSql } from "sql-parser-cst";

import { CONFIG_READER, commentsFrom, unplaced } from "./found-comment.ts";
import type { FoundComment } from "./found-comment.ts";

type SourceComment = ReturnType<typeof tomlSourceComments>[number];

/** @hime5 msch.config-comments.start */
const START = 0;

/** @hime5 msch.config-comments.next */
const NEXT = 1;

const keyed =
  (read: (source: string) => readonly SourceComment[]) =>
  (source: string): readonly FoundComment[] =>
    pipe(
      read(source),
      Arr.map((comment): FoundComment => ({ ...comment, places: [], hashbang: false })),
    );

export const yamlComments = commentsFrom(CONFIG_READER.yaml)(keyed(yamlSourceComments));

export const tomlComments = commentsFrom(CONFIG_READER.toml)(keyed(tomlSourceComments));

/** @hime5 msch.config-comments.sql-comment */
interface SqlComment {
  readonly text: string;
  readonly range: readonly [number, number];
}

const isSqlComment = (value: unknown): value is SqlComment =>
  isPlainRecord(value) &&
  (value["type"] === "line_comment" || value["type"] === "block_comment") &&
  Predicate.isString(value["text"]) &&
  Arr.isArray(value["range"]);

export const sqlComments = commentsFrom(CONFIG_READER.sql)(
  unplaced((source) => {
    const program = parseSql(source, {
      dialect: "sqlite",
      includeComments: true,
      includeRange: true,
      paramTypes: [],
    });
    return pipe(
      collectNodes(isSqlComment)(program),
      Arr.map(({ range: [start], text }) => ({ index: start, text })),
    );
  }),
);

const lineStartsOf = (source: string): readonly number[] => {
  const starts: number[] = [START];
  for (let index = START; index < source.length; index += NEXT) {
    if (source[index] === "\n") {
      starts.push(index + NEXT);
    }
  }
  return starts;
};

const offsetAt =
  (starts: readonly number[]) =>
  ({ line, character }: Readonly<{ line: number; character: number }>): number =>
    (starts[line] ?? START) + character;

export const dockerfileComments = commentsFrom(CONFIG_READER.dockerfile)(
  unplaced((source) => {
    const starts = lineStartsOf(source);
    return pipe(
      DockerfileParser.parse(source).getComments(),
      Arr.map((comment) => ({
        index: offsetAt(starts)(comment.getRange().start),
        text: comment.toString(),
      })),
    );
  }),
);
