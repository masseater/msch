import { groupOf } from "@masseater.dev/lint-host/collections";
import { Option, Schema, String as Str, pipe } from "effect";
import { parse } from "yaml";

export const FRONTMATTER = /^---\n(?<yaml>[\s\S]*?)\n---\n/u;

const START = 0;
const Fields = Schema.Record(Schema.String, Schema.Unknown);
const decodeFields = Schema.decodeUnknownOption(Fields);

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
