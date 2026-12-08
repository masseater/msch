import { DockerfileParser } from "dockerfile-ast";
import { Array as Arr, Number as Num, String as Str, pipe } from "effect";
import { parse as parseSql } from "sql-parser-cst";

import {
  collectNodes,
  isRecord,
  tomlSourceComments,
  yamlSourceComments,
} from "#/shared/lib/config-comments.ts";

import { commentsFrom } from "./found-comment.ts";

/**
 * Width of the line break added to each line length when turning a line and column into an offset.
 * @hime5 msch.config-comments.next
 */
const NEXT = 1;

/** Finds the comments in a YAML file so they can be banned. */
export const yamlComments = commentsFrom("yaml")(yamlSourceComments);

/** Finds the comments in a TOML file so they can be banned. */
export const tomlComments = commentsFrom("toml")(tomlSourceComments);

/** Line or block comment node of the SQL parser with its text and source range. */
interface SqlComment {
  readonly text: string;
  readonly range: readonly [number, number];
}

/** Recognizes a SQL comment node among the parsed tree's nodes. */
const isSqlComment = (value: unknown): value is SqlComment =>
  isRecord(value) &&
  (value["type"] === "line_comment" || value["type"] === "block_comment") &&
  typeof value["text"] === "string" &&
  Arr.isArray(value["range"]);

/** Finds the comments in a SQLite file through the SQL parser. */
export const sqlComments = commentsFrom("sql")((source) => {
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
});

/** Turns a zero-based line and column into an offset in the source. */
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

/** Finds the comments in a Dockerfile and where each starts. */
export const dockerfileComments = commentsFrom("dockerfile")((source) => {
  const lines = Str.split(source, "\n");
  return pipe(
    DockerfileParser.parse(source).getComments(),
    Arr.map((comment) => ({
      index: offsetAt(lines)(comment.getRange().start),
      text: comment.toString(),
    })),
  );
});
