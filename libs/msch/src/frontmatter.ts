import { Array as Arr, Option, Predicate, Schema, String as Str, pipe } from "effect";
import { fromMarkdown } from "mdast-util-from-markdown";
import { frontmatterFromMarkdown } from "mdast-util-frontmatter";
import { frontmatter } from "micromark-extension-frontmatter";
import { parse } from "yaml";

/** @hime5 msch.frontmatter.kind */
const FRONTMATTER_KIND = "yaml";

/** @hime5 msch.frontmatter.start */
const START = 0;

/** @hime5 msch.frontmatter.crlf */
const CRLF = "\r\n";

/** @hime5 msch.frontmatter.lf */
const LF = "\n";

/** @hime5 msch.frontmatter.fields */
const Fields = Schema.Record(Schema.String, Schema.Unknown);

const decodeFields = Schema.decodeUnknownOption(Fields);

/** @hime5 msch.frontmatter.frontmatter-type */
export interface Frontmatter {
  readonly fields: typeof Fields.Type;
  readonly body: string;
}

const dropLeadingLineBreak = (tail: string): string => {
  if (Str.startsWith(CRLF)(tail)) {
    return Str.slice(CRLF.length)(tail);
  }
  if (Str.startsWith(LF)(tail)) {
    return Str.slice(LF.length)(tail);
  }
  return tail;
};

const rawFrontmatter = (
  source: string,
): Option.Option<{ readonly yaml: string; readonly body: string }> => {
  const tree = fromMarkdown(source, {
    extensions: [frontmatter([FRONTMATTER_KIND])],
    mdastExtensions: [frontmatterFromMarkdown([FRONTMATTER_KIND])],
  });
  return pipe(
    Arr.head(tree.children),
    Option.flatMap((node) => {
      if (node.type !== FRONTMATTER_KIND || Predicate.isUndefined(node.position)) {
        return Option.none();
      }
      const startOffset = node.position.start.offset;
      const endOffset = node.position.end.offset;
      if (startOffset !== START || Predicate.isUndefined(endOffset)) {
        return Option.none();
      }
      return Option.some({
        yaml: node.value,
        body: dropLeadingLineBreak(Str.slice(endOffset)(source)),
      });
    }),
  );
};

export const stripFrontmatter = (source: string): string =>
  pipe(
    rawFrontmatter(source),
    Option.map(({ body }) => body),
    Option.getOrElse(() => source),
  );

export const splitFrontmatter = (source: string): Option.Option<Frontmatter> =>
  pipe(
    rawFrontmatter(source),
    Option.flatMap(({ yaml, body }) =>
      pipe(
        Option.liftThrowable((text: string): unknown => parse(text))(yaml),
        Option.flatMap(decodeFields),
        Option.map((fields): Frontmatter => ({ fields, body })),
      ),
    ),
  );
