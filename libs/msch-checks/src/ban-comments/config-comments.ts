import {
  collectNodes,
  tomlSourceComments,
  yamlSourceComments,
} from "@r_masseater/msch-workspace/config-comments";
import { DockerfileParser } from "dockerfile-ast";
import { Array as Arr, Schema, pipe } from "effect";
import { parse as parseSql } from "sql-parser-cst";

import { CONFIG_READER, commentsFrom, foundComments, unplaced } from "./found-comment.ts";
import type { FoundComment } from "./found-comment.ts";

type SourceComment = ReturnType<typeof tomlSourceComments>[number];

/** @hime5 msch.config-comments.start */
const START = 0;

/** @hime5 msch.config-comments.step */
const STEP = 1;

const keyed = ({
  body,
  path,
}: SourceComment): Pick<FoundComment, "body" | "path" | "hashbang"> => ({
  body,
  path,
  hashbang: false,
});

export const yamlComments = commentsFrom(CONFIG_READER.yaml)(
  foundComments(yamlSourceComments, keyed),
);

export const tomlComments = commentsFrom(CONFIG_READER.toml)(
  foundComments(tomlSourceComments, keyed),
);

/** @hime5 msch.config-comments.sql-comment-types */
const SQL_COMMENT_TYPES = ["line_comment", "block_comment"] as const;

const isSqlComment = Schema.is(
  Schema.Struct({
    type: Schema.Literals(SQL_COMMENT_TYPES),
    text: Schema.String,
    range: Schema.Tuple([Schema.Finite, Schema.Finite]),
  }),
);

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
  for (let index = START; index < source.length; index += STEP) {
    if (source[index] === "\n") {
      starts.push(index + STEP);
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
