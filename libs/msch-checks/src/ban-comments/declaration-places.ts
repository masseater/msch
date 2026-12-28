import { Array as Arr, Option, Predicate, String as Str, pipe } from "effect";
import type { ESTree } from "rolldown/utils";

/** @hime5 msch.declaration-places.places */
export const DECLARATION_PLACE = {
  valueConst: "value-const",
  underivedType: "underived-type",
  export: "export",
} as const;

export const PLACES = [
  DECLARATION_PLACE.valueConst,
  DECLARATION_PLACE.underivedType,
  DECLARATION_PLACE.export,
] as const;

export type Place = (typeof PLACES)[number];

/** @hime5 msch.declaration-places.placed-statement */
export interface PlacedStatement {
  readonly start: number;
  readonly places: readonly Place[];
}

type Statement = ESTree.Program["body"][number];

type Declaration = NonNullable<ESTree.ExportNamedDeclaration["declaration"]>;

/** @hime5 msch.declaration-places.callable-values */
const CALLABLE_VALUES: ReadonlySet<string> = new Set([
  "ArrowFunctionExpression",
  "FunctionExpression",
  "ClassExpression",
]);

const NONE: readonly Place[] = [];

const holdsValue = ({ id, init }: ESTree.VariableDeclarator): boolean =>
  Predicate.isNotNullish(init) &&
  (!CALLABLE_VALUES.has(init.type) || Predicate.isNotNullish(id.typeAnnotation));

const isDirectTypeQuery = (node: ESTree.TSType): boolean => {
  if (node.type === "TSTypeQuery") {
    return true;
  }
  if (node.type === "TSParenthesizedType" || node.type === "TSTypeOperator") {
    return isDirectTypeQuery(node.typeAnnotation);
  }
  if (node.type === "TSIndexedAccessType") {
    return isDirectTypeQuery(node.objectType);
  }
  return false;
};

const declarationPlaces = (node: Declaration): readonly Place[] => {
  if (
    node.type === "VariableDeclaration" &&
    node.kind === "const" &&
    pipe(node.declarations, Arr.every(holdsValue))
  ) {
    return [DECLARATION_PLACE.valueConst];
  }
  if (
    node.type === "TSInterfaceDeclaration" ||
    (node.type === "TSTypeAliasDeclaration" && !isDirectTypeQuery(node.typeAnnotation))
  ) {
    return [DECLARATION_PLACE.underivedType];
  }
  return NONE;
};

const statementPlaces = (node: Statement): readonly Place[] => {
  if (node.type === "ExportNamedDeclaration") {
    return [
      DECLARATION_PLACE.export,
      ...Option.match(Option.fromNullishOr(node.declaration), {
        onNone: () => NONE,
        onSome: declarationPlaces,
      }),
    ];
  }
  if (node.type === "ExportDefaultDeclaration" || node.type === "ExportAllDeclaration") {
    return [DECLARATION_PLACE.export];
  }
  if (
    node.type === "VariableDeclaration" ||
    node.type === "TSInterfaceDeclaration" ||
    node.type === "TSTypeAliasDeclaration"
  ) {
    return declarationPlaces(node);
  }
  return NONE;
};

/** @hime5 msch.declaration-places.declared-module */
type DeclaredModule = ESTree.TSModuleDeclaration | ESTree.TSGlobalDeclaration;

const declaredModule = (node: Statement): Option.Option<DeclaredModule> => {
  if (node.type === "TSModuleDeclaration") {
    return Option.some(node);
  }
  if (node.type === "ExportNamedDeclaration") {
    return Option.fromNullishOr(node.declaration).pipe(
      Option.filter(
        (declaration): declaration is DeclaredModule => declaration.type === "TSModuleDeclaration",
      ),
    );
  }
  return Option.none();
};

const statementsWithin = (node: Statement): readonly Statement[] => [
  node,
  ...pipe(
    declaredModule(node),
    Option.flatMap((module) => Option.fromNullishOr(module.body)),
    Option.match({
      onNone: () => [],
      onSome: (body) => pipe(body.body, Arr.flatMap(statementsWithin)),
    }),
  ),
];

export const placedStatements = (program: ESTree.Program): readonly PlacedStatement[] =>
  pipe(
    program.body,
    Arr.flatMap(statementsWithin),
    Arr.map((node) => ({ start: node.start, places: statementPlaces(node) })),
  );

/** @hime5 msch.declaration-places.line-break */
const LINE_BREAK = "\n";

/** @hime5 msch.declaration-places.next-line-parts */
const NEXT_LINE_PARTS = 2;

const isNextLine = (between: string): boolean =>
  Str.isEmpty(Str.trim(between)) && Str.split(between, LINE_BREAK).length === NEXT_LINE_PARTS;

export const placesBelow =
  (statements: readonly PlacedStatement[], source: string) =>
  (commentEnd: number): readonly Place[] =>
    pipe(
      statements,
      Arr.findFirst(({ start }) => start >= commentEnd),
      Option.filter(({ start }) => isNextLine(Str.slice(commentEnd, start)(source))),
      Option.match({ onNone: () => NONE, onSome: ({ places }) => places }),
    );
