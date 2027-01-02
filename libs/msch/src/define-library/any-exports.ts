import { declarationsOf, isTypeDeclaration, resolvedSymbol } from "@r_masseater/repo-kit/syntax";
import { Array as Arr, Option, pipe } from "effect";
import type { Node } from "tsrs/ast";
import { isModuleDeclaration, isTypeAliasDeclaration } from "tsrs/ast/is";
import { TypeFlags } from "tsrs/sync";
import type { Checker, Project, Symbol as TypeSymbol, Type } from "tsrs/sync";

const holdsValue = (declaration: Node): boolean =>
  !isTypeDeclaration(declaration) && !isModuleDeclaration(declaration);

const typesOf = (checker: Checker, symbol: TypeSymbol): readonly Type[] => {
  const declarations = declarationsOf(symbol);
  return [
    ...pipe(
      Arr.findFirst(declarations, isTypeAliasDeclaration),
      Option.map(() => checker.getDeclaredTypeOfSymbol(symbol)),
      Option.toArray,
    ),
    ...pipe(
      Arr.findFirst(declarations, holdsValue),
      Option.map(() => checker.getTypeOfSymbol(symbol)),
      Option.toArray,
    ),
  ];
};

export const anyExportsIn =
  ({ program, checker }: Pick<Project, "checker" | "program">) =>
  (file: string): readonly string[] => {
    const resolved = resolvedSymbol(checker);
    return pipe(
      Option.fromNullishOr(program.getSourceFile(file)),
      Option.flatMapNullishOr((source) => checker.getSymbolAtLocation(source)),
      Option.map((module) => checker.getExportsOfModule(module)),
      Option.getOrElse((): readonly TypeSymbol[] => []),
      Arr.filter((exported) =>
        pipe(
          typesOf(checker, resolved(exported)),
          Arr.some(({ flags }) => flags === TypeFlags.Any),
        ),
      ),
      Arr.map(({ name }) => name),
    );
  };
