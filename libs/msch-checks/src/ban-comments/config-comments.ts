import {
  collectNodes,
  isRecord,
  tomlSourceComments,
  yamlSourceComments,
} from "@r_masseater/msch-workspace/config-comments";
import { DockerfileParser } from "dockerfile-ast";
import { Array as Arr, Number as Num, Predicate, String as Str, pipe } from "effect";
import { parse as parseSql } from "sql-parser-cst";

import { commentsFrom, unplaced } from "./found-comment.ts";
import type { FoundComment } from "./found-comment.ts";

type SourceComment = ReturnType<typeof tomlSourceComments>[number];

/** @hime5 msch.config-comments.next */
const NEXT = 1;

const keyed =
  (read: (source: string) => readonly SourceComment[]) =>
  (source: string): readonly FoundComment[] =>
    pipe(
      read(source),
      Arr.map((comment): FoundComment => ({ ...comment, places: [], hashbang: false })),
    );

export const yamlComments = commentsFrom("yaml")(keyed(yamlSourceComments));

export const tomlComments = commentsFrom("toml")(keyed(tomlSourceComments));

/** @hime5 msch.config-comments.sql-comment */
interface SqlComment {
  readonly text: string;
  readonly range: readonly [number, number];
}

const isSqlComment = (value: unknown): value is SqlComment =>
  isRecord(value) &&
  (value["type"] === "line_comment" || value["type"] === "block_comment") &&
  Predicate.isString(value["text"]) &&
  Arr.isArray(value["range"]);

export const sqlComments = commentsFrom("sql")(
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

const offsetAt =
  (lines: readonly string[]) =>
  ({ line, character }: Readonly<{ line: number; character: number }>): number =>
    character +
    pipe(
      lines,
      Arr.take(line),
      Arr.map((text) => text.length + NEXT),
      Num.sumAll,
    );

export const dockerfileComments = commentsFrom("dockerfile")(
  unplaced((source) => {
    const lines = Str.split(source, "\n");
    return pipe(
      DockerfileParser.parse(source).getComments(),
      Arr.map((comment) => ({
        index: offsetAt(lines)(comment.getRange().start),
        text: comment.toString(),
      })),
    );
  }),
);
