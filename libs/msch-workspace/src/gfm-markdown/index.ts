import { Array as Arr, Predicate, pipe } from "effect";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";

/** @internal */
export const readGfm = (text: string): ReturnType<typeof fromMarkdown> =>
  fromMarkdown(text, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });

/** @internal */
export const gfmDescendants = (node: unknown): readonly Readonly<Record<string, unknown>>[] => {
  if (!Predicate.isReadonlyObject(node)) {
    return [];
  }
  const { children } = node;
  if (!Arr.isArray(children)) {
    return [node];
  }
  return [node, ...pipe(children, Arr.flatMap(gfmDescendants))];
};
