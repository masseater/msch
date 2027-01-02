import { declarationsOf, isTypeDeclaration, resolvedSymbol } from "@r_masseater/repo-kit/syntax";
import { Array as Arr, Option, pipe } from "effect";
import { TypeFlags } from "tsrs/sync";
import type { Checker, Project, Symbol as TypeSymbol, Type } from "tsrs/sync";

const typeOf = (checker: Checker, symbol: TypeSymbol): Type => {
  if (pipe(declarationsOf(symbol), Arr.every(isTypeDeclaration))) {
    return checker.getDeclaredTypeOfSymbol(symbol);
  }
  return checker.getTypeOfSymbol(symbol);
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
      Arr.filter((exported) => typeOf(checker, resolved(exported)).flags === TypeFlags.Any),
      Arr.map(({ name }) => name),
    );
  };
