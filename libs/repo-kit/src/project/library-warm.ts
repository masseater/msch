import { Array as Arr, Option, pipe } from "effect";

import { isVariableDeclaration } from "#/compiler.ts";
import type { Checker, Node, Type, TypeSymbol } from "#/compiler.ts";
import {
  declarationsOf,
  isAliasSymbol,
  isGenericDeclaration,
  isTypeDeclaration,
  resolvedSymbol,
} from "#/syntax.ts";

import { prefetchOf } from "./memo-checker.ts";
import { eachAlone, schemaProbesAhead } from "./probes.ts";

const isPlainTypeSymbol = (symbol: TypeSymbol): boolean =>
  pipe(
    declarationsOf(symbol),
    Arr.findFirst(isTypeDeclaration),
    Option.exists((declaration) => !isGenericDeclaration(declaration)),
  );

const declaredTypesAhead = (checker: Checker, symbols: readonly TypeSymbol[]): void => {
  const { ahead, unionMembers } = prefetchOf(checker);
  const plain = pipe(symbols, Arr.filter(isPlainTypeSymbol));
  ahead("getDeclaredTypeOfSymbol", eachAlone(plain));
  const declared = pipe(
    plain,
    Arr.map((symbol) => checker.getDeclaredTypeOfSymbol(symbol)),
  );
  unionMembers(declared);
  const objects = pipe(
    declared,
    Arr.filter((type: Type) => !type.isUnionType() && !type.isLiteralType()),
  );
  ahead("getApparentType", eachAlone(objects));
  ahead(
    "getPropertiesOfType",
    pipe(
      objects,
      Arr.filter((type) => checker.getApparentType(type).id === type.id),
      eachAlone,
    ),
  );
};

const valueSitesOf = (symbols: readonly TypeSymbol[]): readonly (readonly [TypeSymbol, Node])[] =>
  pipe(
    symbols,
    Arr.flatMap((symbol) =>
      pipe(
        declarationsOf(symbol),
        Arr.findFirst(isVariableDeclaration),
        Option.map((declaration): readonly [TypeSymbol, Node] => [symbol, declaration]),
        Option.toArray,
      ),
    ),
  );

const schemaValuesAhead = (checker: Checker, symbols: readonly TypeSymbol[]): void => {
  const sites = valueSitesOf(symbols);
  prefetchOf(checker).ahead(
    "getTypeOfSymbolAtLocation",
    pipe(
      sites,
      Arr.map(([symbol, node]): readonly unknown[] => [symbol, node]),
    ),
  );
  schemaProbesAhead(checker)(
    pipe(
      sites,
      Arr.map(([symbol, node]) => checker.getTypeOfSymbolAtLocation(symbol, node)),
    ),
  );
};

/** @internal */
export const warmLevel = (checker: Checker, exports: readonly TypeSymbol[]): void => {
  const aliases = pipe(exports, Arr.filter(isAliasSymbol));
  prefetchOf(checker).ahead("getAliasedSymbol", eachAlone(aliases));
  const resolved = pipe(exports, Arr.map(resolvedSymbol(checker)));
  declaredTypesAhead(checker, resolved);
  schemaValuesAhead(checker, resolved);
};
