import { groupOf } from "@r_masseater/node-repo/text";
import { Option, Schema, String as Str, pipe } from "effect";
import { parse } from "yaml";

/** @hime5 msch.frontmatter.frontmatter */
export const FRONTMATTER = /^---\n(?<yaml>[\s\S]*?)\n---\n/u;

/** @hime5 msch.frontmatter.start */
const START = 0;

/** @hime5 msch.frontmatter.fields */
const Fields = Schema.Record(Schema.String, Schema.Unknown);

const decodeFields = Schema.decodeUnknownOption(Fields);

/** @hime5 msch.frontmatter.frontmatter-type */
export interface Frontmatter {
  readonly fields: typeof Fields.Type;
  readonly body: string;
}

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
