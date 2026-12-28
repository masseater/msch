import { Array as Arr, Option, pipe } from "effect";
import { getStaticTOMLValue, parseTOML } from "toml-eslint-parser";
import type { AST } from "toml-eslint-parser";

/** @hime5 msch.toml-entries.entry */
interface TomlEntry {
  readonly path: readonly string[];
  readonly pair: AST.TOMLKeyValue;
}

/** @internal */
export const keyName = (part: AST.TOMLBare | AST.TOMLQuoted): string => {
  if (part.type === "TOMLBare") {
    return part.name;
  }
  return part.value;
};

const entriesOfNode =
  (prefix: readonly string[]) =>
  (node: AST.TOMLKeyValue | AST.TOMLContentNode): readonly TomlEntry[] => {
    if (node.type === "TOMLKeyValue") {
      const path = [...prefix, ...pipe(node.key.keys, Arr.map(keyName))];
      return [{ path, pair: node }, ...entriesOfNode(path)(node.value)];
    }
    if (node.type === "TOMLInlineTable") {
      return pipe(node.body, Arr.flatMap(entriesOfNode(prefix)));
    }
    if (node.type === "TOMLArray") {
      return pipe(node.elements, Arr.flatMap(entriesOfNode(prefix)));
    }
    return [];
  };

const entriesOfItem = (item: AST.TOMLKeyValue | AST.TOMLTable): readonly TomlEntry[] => {
  if (item.type === "TOMLTable") {
    const prefix = pipe(item.resolvedKey, Arr.map(String));
    return pipe(item.body, Arr.flatMap(entriesOfNode(prefix)));
  }
  return entriesOfNode([])(item);
};

export const readTomlProgram = (source: string): Option.Option<AST.TOMLProgram> =>
  Option.liftThrowable(() => parseTOML(source))();

export const readStaticToml = (source: string): Option.Option<unknown> =>
  Option.map(readTomlProgram(source), (program) => getStaticTOMLValue(program));

export const tomlTables = (program: AST.TOMLProgram): readonly AST.TOMLTable[] =>
  pipe(
    program.body,
    Arr.flatMap(({ body }) => body),
    Arr.filter((node): node is AST.TOMLTable => node.type === "TOMLTable"),
  );

export const tomlEntries = (program: AST.TOMLProgram): readonly TomlEntry[] =>
  pipe(
    program.body,
    Arr.flatMap(({ body }) => body),
    Arr.flatMap(entriesOfItem),
  );
