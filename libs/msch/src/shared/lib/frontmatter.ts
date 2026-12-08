import { groupOf } from "@r_masseater/node-repo/text";
import { Option, Schema, String as Str, pipe } from "effect";
import { parse } from "yaml";

/**
 * Finds the YAML frontmatter at the top of a Markdown file.
 * @hime5 msch.frontmatter.frontmatter
 */
export const FRONTMATTER = /^---\n(?<yaml>[\s\S]*?)\n---\n/u;

/**
 * Offset where a Markdown file begins.
 * @hime5 msch.frontmatter.start
 */
const START = 0;

/** Shape of frontmatter as an object with unchecked values. */
const Fields = Schema.Record(Schema.String, Schema.Unknown);

/** Reads frontmatter as an object. */
const decodeFields = Schema.decodeUnknownOption(Fields);

/** The fields of a Markdown file's frontmatter and the body below it. */
export interface Frontmatter {
  readonly fields: typeof Fields.Type;
  readonly body: string;
}

/** Splits a Markdown file into its frontmatter fields and body. */
export const splitFrontmatter = (source: string): Option.Option<Frontmatter> =>
  pipe(
    Option.fromNullishOr(FRONTMATTER.exec(source)),
    Option.flatMap((found) =>
      pipe(
        groupOf("yaml")(found),
        Option.flatMap(Option.liftThrowable((yaml: string): unknown => parse(yaml))),
        Option.flatMap(decodeFields),
        Option.map((fields): Frontmatter => ({
          fields,
          body: Str.slice(found[START].length)(source),
        })),
      ),
    ),
  );
