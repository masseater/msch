import { TS_WRAPPER_TYPE } from "@r_masseater/msch-vocabulary";
import { Array as Arr, Option, Predicate, String as Str, pipe } from "effect";

/** @hime5 msch.test-fixture-ast.node */
type AstNode = Readonly<Record<string, unknown>>;

/** @hime5 msch.test-fixture-ast.expr-checker */
type ExprChecker = (node: unknown, localConsts: ReadonlySet<string>) => readonly string[];

/** @hime5 msch.test-fixture-ast.statement-result */
interface StatementResult {
  readonly reasons: readonly string[];
  readonly declared: readonly string[];
}

/** @hime5 msch.test-fixture-ast.allowed-unary-operators */
const ALLOWED_UNARY_OPERATORS = new Set(["-", "+", "!"]);

/** @hime5 msch.test-fixture-ast.allowed-type-declarations */
const ALLOWED_TYPE_DECLARATIONS = new Set(["TSTypeAliasDeclaration", "TSInterfaceDeclaration"]);

/** @hime5 msch.test-fixture-ast.nothing-to-report */
const NOTHING_TO_REPORT: StatementResult = { reasons: [], declared: [] };

const reasonOnly = (reasons: readonly string[]): StatementResult => ({ reasons, declared: [] });

const arrayField = (node: AstNode, key: string): readonly unknown[] => {
  const value = node[key];
  if (Arr.isArray(value)) {
    return value;
  }
  return [];
};

const nodeTypeOf = (node: AstNode): string => {
  const { type: kind } = node;
  if (Predicate.isString(kind)) {
    return kind;
  }
  return "Unknown";
};

const isAsConstAnnotation = (annotation: unknown): boolean =>
  Predicate.isReadonlyObject(annotation) &&
  annotation["type"] === "TSTypeReference" &&
  Predicate.isReadonlyObject(annotation["typeName"]) &&
  annotation["typeName"]["type"] === "Identifier" &&
  annotation["typeName"]["name"] === "const" &&
  !Predicate.isNotNullish(annotation["typeArguments"]);

const isLocalConstRoot = (node: unknown, localConsts: ReadonlySet<string>): boolean => {
  if (!Predicate.isReadonlyObject(node)) {
    return false;
  }
  if (node["type"] === "Identifier") {
    return Predicate.isString(node["name"]) && localConsts.has(node["name"]);
  }
  if (node["type"] === "MemberExpression") {
    return isLocalConstRoot(node["object"], localConsts);
  }
  return false;
};

const checkArrayElement = (
  element: unknown,
  localConsts: ReadonlySet<string>,
  checkExpr: ExprChecker,
): readonly string[] => {
  if (!Predicate.isNotNullish(element)) {
    return ["array hole is not allowed in a pure test fixture"];
  }
  if (Predicate.isReadonlyObject(element) && element["type"] === "SpreadElement") {
    return checkExpr(element["argument"], localConsts);
  }
  return checkExpr(element, localConsts);
};

const checkPropertyBody = (
  entry: AstNode,
  localConsts: ReadonlySet<string>,
  checkExpr: ExprChecker,
): readonly string[] => {
  if (entry["method"] === true) {
    return ["object method is not allowed in a pure test fixture"];
  }
  if (entry["kind"] !== "init") {
    return [`object ${String(entry["kind"])}ter is not allowed in a pure test fixture`];
  }
  const valueReasons = checkExpr(entry["value"], localConsts);
  if (entry["computed"] === true) {
    return [...checkExpr(entry["key"], localConsts), ...valueReasons];
  }
  return valueReasons;
};

const checkObjectProperty = (
  entry: unknown,
  localConsts: ReadonlySet<string>,
  checkExpr: ExprChecker,
): readonly string[] => {
  if (!Predicate.isReadonlyObject(entry)) {
    return ["invalid object property in pure test fixture"];
  }
  if (entry["type"] === "SpreadElement") {
    return checkExpr(entry["argument"], localConsts);
  }
  if (entry["type"] !== "Property") {
    return [`${nodeTypeOf(entry)} is not allowed in a pure test fixture object`];
  }
  return checkPropertyBody(entry, localConsts, checkExpr);
};

const checkMemberExpression = (
  node: AstNode,
  localConsts: ReadonlySet<string>,
  checkExpr: ExprChecker,
): readonly string[] => {
  if (!isLocalConstRoot(node["object"], localConsts)) {
    return ["MemberExpression must access a local pure const"];
  }
  if (node["computed"] === true) {
    return checkExpr(node["property"], localConsts);
  }
  return [];
};

const checkUnaryExpression = (
  node: AstNode,
  localConsts: ReadonlySet<string>,
  checkExpr: ExprChecker,
): readonly string[] => {
  const { operator } = node;
  if (!Predicate.isString(operator) || !ALLOWED_UNARY_OPERATORS.has(operator)) {
    return [`UnaryExpression with ${String(operator)} is not allowed`];
  }
  return checkExpr(node["argument"], localConsts);
};

const checkWrappedExpression = (
  node: AstNode,
  localConsts: ReadonlySet<string>,
  checkExpr: ExprChecker,
): Option.Option<readonly string[]> => {
  const kind = nodeTypeOf(node);
  if (kind === "UnaryExpression") {
    return Option.some(checkUnaryExpression(node, localConsts, checkExpr));
  }
  if (
    kind === TS_WRAPPER_TYPE.satisfiesExpression ||
    kind === TS_WRAPPER_TYPE.parenthesizedExpression
  ) {
    return Option.some(checkExpr(node["expression"], localConsts));
  }
  if (kind === TS_WRAPPER_TYPE.asExpression) {
    if (!isAsConstAnnotation(node["typeAnnotation"])) {
      return Option.some(["TSAsExpression is only allowed as 'as const'"]);
    }
    return Option.some(checkExpr(node["expression"], localConsts));
  }
  return Option.none();
};

const checkCollectionExpression = (
  node: AstNode,
  localConsts: ReadonlySet<string>,
  checkExpr: ExprChecker,
): Option.Option<readonly string[]> => {
  const kind = nodeTypeOf(node);
  if (kind === "TemplateLiteral") {
    return Option.some(
      pipe(
        arrayField(node, "expressions"),
        Arr.flatMap((expr) => checkExpr(expr, localConsts)),
      ),
    );
  }
  if (kind === "ArrayExpression") {
    return Option.some(
      pipe(
        arrayField(node, "elements"),
        Arr.flatMap((element) => checkArrayElement(element, localConsts, checkExpr)),
      ),
    );
  }
  if (kind === "ObjectExpression") {
    return Option.some(
      pipe(
        arrayField(node, "properties"),
        Arr.flatMap((prop) => checkObjectProperty(prop, localConsts, checkExpr)),
      ),
    );
  }
  return Option.none();
};

const checkSimpleExpression = (
  node: AstNode,
  localConsts: ReadonlySet<string>,
  checkExpr: ExprChecker,
): Option.Option<readonly string[]> => {
  const kind = nodeTypeOf(node);
  if (kind === "Literal") {
    return Option.some([]);
  }
  if (kind === "Identifier") {
    if (Predicate.isString(node["name"]) && localConsts.has(node["name"])) {
      return Option.some([]);
    }
    return Option.some([`Identifier ${String(node["name"])} is not a local pure const`]);
  }
  if (kind === "MemberExpression") {
    return Option.some(checkMemberExpression(node, localConsts, checkExpr));
  }
  return Option.none();
};

const checkExpression: ExprChecker = (node, localConsts) => {
  if (!Predicate.isReadonlyObject(node)) {
    return ["missing expression in pure test fixture"];
  }
  const resolved = pipe(
    checkSimpleExpression(node, localConsts, checkExpression),
    Option.orElse(() => checkWrappedExpression(node, localConsts, checkExpression)),
    Option.orElse(() => checkCollectionExpression(node, localConsts, checkExpression)),
  );
  return Option.getOrElse(resolved, () => [
    `${nodeTypeOf(node)} is not allowed in a pure test fixture`,
  ]);
};

const checkDeclarator = (
  declarator: unknown,
  localConsts: ReadonlySet<string>,
): StatementResult => {
  if (!Predicate.isReadonlyObject(declarator)) {
    return reasonOnly(["invalid variable declarator in pure test fixture"]);
  }
  const { id, init } = declarator;
  if (
    !Predicate.isReadonlyObject(id) ||
    id["type"] !== "Identifier" ||
    !Predicate.isString(id["name"])
  ) {
    return reasonOnly(["destructured binding is not allowed in a pure test fixture"]);
  }
  if (!Predicate.isNotNullish(init)) {
    return reasonOnly([`const ${id["name"]} must have a pure value initializer`]);
  }
  return { reasons: checkExpression(init, localConsts), declared: [id["name"]] };
};

const collectDeclarators = (
  declarations: readonly unknown[],
  localConsts: ReadonlySet<string>,
): StatementResult => {
  const known = new Set(localConsts);
  const reasons: string[] = [];
  const declared: string[] = [];
  for (const declarator of declarations) {
    const result = checkDeclarator(declarator, known);
    reasons.push(...result.reasons);
    declared.push(...result.declared);
    for (const name of result.declared) {
      known.add(name);
    }
  }
  return { reasons, declared };
};

const checkVariableDeclaration = (
  node: AstNode,
  localConsts: ReadonlySet<string>,
): StatementResult => {
  if (node["kind"] !== "const") {
    return reasonOnly([
      `VariableDeclaration with '${String(node["kind"])}' is not allowed; use const`,
    ]);
  }
  return collectDeclarators(arrayField(node, "declarations"), localConsts);
};

const checkExportSpecifier = (
  specifier: unknown,
  localConsts: ReadonlySet<string>,
): readonly string[] => {
  if (!Predicate.isReadonlyObject(specifier)) {
    return ["invalid export specifier in pure test fixture"];
  }
  if (specifier["exportKind"] === "type") {
    return [];
  }
  const { local } = specifier;
  if (
    Predicate.isReadonlyObject(local) &&
    local["type"] === "Identifier" &&
    Predicate.isString(local["name"]) &&
    localConsts.has(local["name"])
  ) {
    return [];
  }
  return ["value export specifier must reference a local pure const"];
};

const checkExportDeclaration = (
  declaration: AstNode,
  localConsts: ReadonlySet<string>,
): StatementResult => {
  const declKind = nodeTypeOf(declaration);
  if (ALLOWED_TYPE_DECLARATIONS.has(declKind)) {
    return NOTHING_TO_REPORT;
  }
  if (declKind === "VariableDeclaration") {
    return checkVariableDeclaration(declaration, localConsts);
  }
  return reasonOnly([`exported ${declKind} is not allowed in a pure test fixture`]);
};

const checkExportNamedDeclaration = (
  node: AstNode,
  localConsts: ReadonlySet<string>,
): StatementResult => {
  if (node["exportKind"] === "type") {
    return NOTHING_TO_REPORT;
  }
  if (Predicate.isReadonlyObject(node["declaration"])) {
    return checkExportDeclaration(node["declaration"], localConsts);
  }
  if (Predicate.isNotNullish(node["source"])) {
    return reasonOnly([
      "value re-export from another module is not allowed in a pure test fixture",
    ]);
  }
  return reasonOnly(
    pipe(
      arrayField(node, "specifiers"),
      Arr.flatMap((specifier) => checkExportSpecifier(specifier, localConsts)),
    ),
  );
};

const checkImportDeclaration = (statement: AstNode): StatementResult => {
  if (statement["importKind"] === "type") {
    return NOTHING_TO_REPORT;
  }
  return reasonOnly(["non-type ImportDeclaration is not allowed in a pure test fixture"]);
};

const checkStatementNode = (
  statement: AstNode,
  localConsts: ReadonlySet<string>,
): StatementResult => {
  const kind = nodeTypeOf(statement);
  if (kind === "ImportDeclaration") {
    return checkImportDeclaration(statement);
  }
  if (ALLOWED_TYPE_DECLARATIONS.has(kind)) {
    return NOTHING_TO_REPORT;
  }
  if (kind === "VariableDeclaration") {
    return checkVariableDeclaration(statement, localConsts);
  }
  if (kind === "ExportNamedDeclaration") {
    return checkExportNamedDeclaration(statement, localConsts);
  }
  return reasonOnly([`${kind} is not allowed in a pure test fixture`]);
};

const checkStatement = (statement: unknown, localConsts: ReadonlySet<string>): StatementResult => {
  if (!Predicate.isReadonlyObject(statement)) {
    return reasonOnly(["invalid statement in pure test fixture"]);
  }
  return checkStatementNode(statement, localConsts);
};

/** @internal */
export const findImpureFixtureReasons = (program: unknown): readonly string[] => {
  if (!Predicate.isReadonlyObject(program) || !Arr.isArray(program["body"])) {
    return ["could not read program body"];
  }
  const localConsts = new Set<string>();
  const reasons: string[] = [];
  for (const statement of program["body"]) {
    const result = checkStatement(statement, localConsts);
    reasons.push(...result.reasons);
    for (const name of result.declared) {
      localConsts.add(name);
    }
  }
  return pipe(reasons, Arr.dedupe, Arr.filter(Str.isNonEmpty));
};
