import {
  SignatureKind,
  isInterfaceDeclaration,
  isModuleBlock,
} from "@r_masseater/repo-kit/compiler";
import type { Checker, Declaration, SourceFile, TypeSymbol } from "@r_masseater/repo-kit/compiler";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { declarationsOf, isTypeDeclaration, resolvedSymbol } from "@r_masseater/repo-kit/syntax";
import { Array as Arr, Option, String as Str, pipe } from "effect";

/** @hime5 msch.public-entry-names.rule */
const RULE: RuleName = "public-entry-name";

/** @hime5 msch.public-entry-names.contract-brands */
const CONTRACT_BRANDS: ReadonlySet<string> = new Set([
  "__WORKER_ENTRYPOINT_BRAND",
  "__DURABLE_OBJECT_BRAND",
]);

/** @hime5 msch.public-entry-names.verdict */
type Verdict = "allowed" | "type" | "value" | "outside";

/** @hime5 msch.public-entry-names.reasons */
const REASONS: Readonly<Record<Exclude<Verdict, "allowed">, string>> = {
  type: "is a type that callers can derive. Stop exporting it: callers write Parameters<typeof f>[0] or ReturnType<typeof f> of the function that uses it. When no exported function uses it, declare it where it is used. Only a type that no function call carries stays public: a Worker RPC contract, or an interface that a declare module block in this package adds members to.",
  value:
    "is not a function. Keep the value inside the package and export the function that uses it.",
  outside: "belongs to another package. Callers import it from there.",
};

const isAugmentation = (declaration: Declaration): boolean =>
  isInterfaceDeclaration(declaration) && isModuleBlock(declaration.parent);

const isWorkerContract = (checker: Checker, symbol: TypeSymbol): boolean =>
  pipe(
    checker.getPropertiesOfType(checker.getDeclaredTypeOfSymbol(symbol)),
    Arr.some(({ name }) => CONTRACT_BRANDS.has(name)),
  );

const isCalled = (checker: Checker, symbol: TypeSymbol): boolean =>
  Arr.isReadonlyArrayNonEmpty(
    checker.getSignaturesOfType(checker.getTypeOfSymbol(symbol), SignatureKind.Call),
  );

const isOwnIn =
  (directory: string) =>
  (declaration: Declaration): boolean =>
    Str.startsWith(`${directory}/`)(declaration.getSourceFile().fileName);

const valueVerdict = (checker: Checker, symbol: TypeSymbol): Verdict => {
  if (isCalled(checker, symbol)) {
    return "allowed";
  }
  return "value";
};

const typeVerdict = (checker: Checker, symbol: TypeSymbol): Verdict => {
  const isAugmented = pipe(declarationsOf(symbol), Arr.some(isAugmentation));
  if (isAugmented || isWorkerContract(checker, symbol)) {
    return "allowed";
  }
  return "type";
};

const verdictOf =
  (checker: Checker, directory: string) =>
  (symbol: TypeSymbol): Verdict => {
    const declarations = declarationsOf(symbol);
    if (!pipe(declarations, Arr.some(isOwnIn(directory)))) {
      return "outside";
    }
    if (pipe(declarations, Arr.every(isTypeDeclaration))) {
      return typeVerdict(checker, symbol);
    }
    return valueVerdict(checker, symbol);
  };

export const publicEntryNamesIn =
  (directory: string, entries: ReadonlySet<string>) =>
  (checker: Checker) =>
  (sourceFile: SourceFile): readonly Problem[] => {
    if (!entries.has(sourceFile.fileName)) {
      return [];
    }
    const resolved = resolvedSymbol(checker);
    const judge = verdictOf(checker, directory);
    const report = problemInFile(RULE);
    return pipe(
      Option.fromNullishOr(checker.getSymbolAtLocation(sourceFile)),
      Option.map((module) => checker.getExportsOfModule(module)),
      Option.getOrElse((): readonly TypeSymbol[] => []),
      Arr.flatMap((exported) => {
        const verdict = judge(resolved(exported));
        if (verdict === "allowed") {
          return [];
        }
        return [report(sourceFile.fileName, `${exported.name} ${REASONS[verdict]}`)];
      }),
    );
  };
