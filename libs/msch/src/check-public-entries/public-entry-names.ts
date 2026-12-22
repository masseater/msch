import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { declarationsOf, isTypeDeclaration, resolvedSymbol } from "@r_masseater/repo-kit/syntax";
import { Array as Arr, Option, String as Str, pipe } from "effect";
import type { Declaration, SourceFile } from "tsrs/ast";
import { isInterfaceDeclaration, isModuleBlock } from "tsrs/ast/is";
import { SignatureKind } from "tsrs/sync";
import type { Checker, Symbol as TypeSymbol } from "tsrs/sync";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.public-entry-names.name-rule */
const NAME_RULE: RuleName = "public-entry-name";

/** @hime5 msch.public-entry-names.value-rule */
const VALUE_RULE: RuleName = "public-entry-value";

/** @hime5 msch.public-entry-names.runs-rule */
const RUNS_RULE: RuleName = "public-entry-runs";

/** @hime5 msch.public-entry-names.contract-brands */
const CONTRACT_BRANDS: ReadonlySet<string> = new Set([
  "__WORKER_ENTRYPOINT_BRAND",
  "__DURABLE_OBJECT_BRAND",
]);

/** @hime5 msch.public-entry-names.running-types */
const RUNNING_TYPES: ReadonlySet<string> = new Set(["~effect/Effect", "~effect/Layer"]);

/** @hime5 msch.public-entry-names.default-export */
const DEFAULT_EXPORT = "default";

/** @hime5 msch.public-entry-names.verdict */
type Verdict = "allowed" | "runs" | "type" | "value" | "outside";

/** @hime5 msch.public-entry-names.rules */
const RULES: Readonly<Record<Exclude<Verdict, "allowed">, RuleName>> = {
  runs: RUNS_RULE,
  type: NAME_RULE,
  value: VALUE_RULE,
  outside: NAME_RULE,
};

/** @hime5 msch.public-entry-names.reasons */
const REASONS: Readonly<Record<Exclude<Verdict, "allowed">, string>> = {
  runs: "runs.",
  type: "is a type that callers can derive. Stop exporting it: callers write Parameters<typeof f>[0] or ReturnType<typeof f> of the function that uses it. When no exported function uses it, declare it where it is used. Only a type that no function call carries stays public: a Worker RPC contract, or an interface that a declare module block in this package adds members to.",
  value:
    "is not a function, an Effect or a Layer. Keep the value inside the package and export the function that uses it.",
  outside: "belongs to another package. Callers import it from there.",
};

const isAugmentation = (declaration: Declaration): boolean =>
  isInterfaceDeclaration(declaration) && isModuleBlock(declaration.parent);

const isNamedIn =
  (names: ReadonlySet<string>) =>
  ({ name }: Readonly<Pick<TypeSymbol, "name">>): boolean =>
    names.has(name);

const isWorkerContract = (checker: Checker, symbol: TypeSymbol): boolean =>
  pipe(
    checker.getPropertiesOfType(checker.getDeclaredTypeOfSymbol(symbol)),
    Arr.some(isNamedIn(CONTRACT_BRANDS)),
  );

const isEffectOrLayer = (checker: Checker, symbol: TypeSymbol): boolean =>
  pipe(
    checker.getPropertiesOfType(checker.getTypeOfSymbol(symbol)),
    Arr.some(isNamedIn(RUNNING_TYPES)),
  );

const isCalled = (checker: Checker, symbol: TypeSymbol): boolean =>
  Arr.isReadonlyArrayNonEmpty(
    checker.getSignaturesOfType(checker.getTypeOfSymbol(symbol), SignatureKind.Call),
  );

const isOwnIn =
  (directories: readonly string[]) =>
  (declaration: Declaration): boolean =>
    pipe(
      directories,
      Arr.some((directory) =>
        Str.startsWith(`${directory}/`)(declaration.getSourceFile().fileName),
      ),
    );

const valueVerdict = (checker: Checker, symbol: TypeSymbol): Verdict => {
  if (isCalled(checker, symbol) || isEffectOrLayer(checker, symbol)) {
    return "runs";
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
  (checker: Checker, directories: readonly string[]) =>
  (symbol: TypeSymbol): Verdict => {
    const declarations = declarationsOf(symbol);
    if (!pipe(declarations, Arr.some(isOwnIn(directories)))) {
      return "outside";
    }
    if (pipe(declarations, Arr.every(isTypeDeclaration))) {
      return typeVerdict(checker, symbol);
    }
    return valueVerdict(checker, symbol);
  };

export const publicEntryNamesIn =
  (directories: readonly string[], entries: ReadonlySet<string>) =>
  (checker: Checker) =>
  (sourceFile: SourceFile): readonly Problem[] => {
    if (!entries.has(sourceFile.fileName)) {
      return [];
    }
    const resolved = resolvedSymbol(checker);
    const judge = verdictOf(checker, directories);
    return pipe(
      Option.fromNullishOr(checker.getSymbolAtLocation(sourceFile)),
      Option.map((module) => checker.getExportsOfModule(module)),
      Option.getOrElse((): readonly TypeSymbol[] => []),
      Arr.flatMap((exported) => {
        const verdict = judge(resolved(exported));
        if (verdict === "allowed" || (verdict === "value" && exported.name === DEFAULT_EXPORT)) {
          return [];
        }
        const report = problemInFile(RULES[verdict]);
        return [report(sourceFile.fileName, `${exported.name} ${REASONS[verdict]}`)];
      }),
    );
  };

const isUnder =
  (rule: RuleName) =>
  (problem: Problem): boolean =>
    problem.rule === rule;

const without =
  (rule: RuleName) =>
  (problems: readonly Problem[]): readonly Problem[] =>
    pipe(
      problems,
      Arr.filter((problem) => problem.rule !== rule),
    );

export const withoutDataPackageValues = (problems: readonly Problem[]): readonly Problem[] => {
  if (pipe(problems, Arr.some(isUnder(RUNS_RULE)))) {
    return without(RUNS_RULE)(problems);
  }
  return without(VALUE_RULE)(problems);
};
