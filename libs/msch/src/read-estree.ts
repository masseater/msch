import { Array as Arr, Option, Predicate, Record as Rec, Schema, pipe } from "effect";
import type { ESTree } from "vite-plus/lint/plugins";

/** @hime5 msch.read-estree.default-import */
const DEFAULT_IMPORT = "default";

/** @hime5 msch.read-estree.namespace-import */
const NAMESPACE_IMPORT = "*";

/** @hime5 msch.read-estree.no-expressions */
const NO_EXPRESSIONS = 0;

/** @hime5 msch.read-estree.position */
export type Position = "range" | "offsets";

export const importedName = (specifier: ESTree.ImportDeclarationSpecifier): string => {
  if (specifier.type === "ImportDefaultSpecifier") {
    return DEFAULT_IMPORT;
  }
  if (specifier.type === "ImportNamespaceSpecifier") {
    return NAMESPACE_IMPORT;
  }
  if (specifier.imported.type === "Identifier") {
    return specifier.imported.name;
  }
  return specifier.imported.value;
};

export const memberSegmentOf = (node: ESTree.MemberExpression): Option.Option<string> => {
  const { property } = node;
  if (!node.computed && property.type === "Identifier") {
    return Option.some(property.name);
  }
  if (property.type === "Literal" && Predicate.isString(property.value)) {
    return Option.some(property.value);
  }
  if (property.type === "TemplateLiteral" && property.expressions.length === NO_EXPRESSIONS) {
    return pipe(
      Arr.head(property.quasis),
      Option.flatMap((quasi) => Option.fromNullishOr(quasi.value.cooked)),
    );
  }
  return Option.none();
};

const isTypeSpecifier = (specifier: ESTree.ImportDeclarationSpecifier): boolean =>
  specifier.type === "ImportSpecifier" && specifier.importKind === "type";

export const isValueImport = (declaration: ESTree.ImportDeclaration): boolean =>
  declaration.importKind !== "type" &&
  (Arr.isReadonlyArrayEmpty(declaration.specifiers) ||
    pipe(
      declaration.specifiers,
      Arr.some((specifier) => !isTypeSpecifier(specifier)),
    ));

export const valueImportLocalNames = (declaration: ESTree.ImportDeclaration): readonly string[] =>
  pipe(
    declaration.specifiers,
    Arr.filter((specifier) => !isTypeSpecifier(specifier)),
    Arr.map((specifier) => specifier.local.name),
  );

const hasPosition = (value: object, position: Position): boolean => {
  if (position === "range") {
    return Predicate.hasProperty(value, "range") && Arr.isArray(value.range);
  }
  return (
    Predicate.hasProperty(value, "start") &&
    Predicate.hasProperty(value, "end") &&
    Predicate.isNumber(value.start) &&
    Predicate.isNumber(value.end)
  );
};

export const isEstreeNode = (
  value: unknown,
  { position }: Readonly<{ position?: Position }> = {},
): value is ESTree.Node =>
  Predicate.hasProperty(value, "type") &&
  Predicate.isString(value.type) &&
  Option.match(Option.fromNullishOr(position), {
    onNone: () => true,
    onSome: (wanted) => hasPosition(value, wanted),
  });

/** @hime5 msch.read-estree.skipped-keys */
const SKIPPED_KEYS: readonly string[] = [
  "parent",
  "loc",
  "range",
  "start",
  "end",
  "tokens",
  "comments",
];

/** @hime5 msch.read-estree.unknown-record-schema */
const UnknownRecordSchema = Schema.Record(Schema.String, Schema.Unknown);

const decodeUnknownRecord = Schema.decodeUnknownOption(UnknownRecordSchema);

const extractNodesFromValue = (value: unknown): readonly ESTree.Node[] => {
  if (isEstreeNode(value)) {
    return [value];
  }
  if (Arr.isArray(value)) {
    return pipe(
      value,
      Arr.filter((item) => isEstreeNode(item)),
    );
  }
  return [];
};

export const childNodesOf = (node: ESTree.Node): readonly ESTree.Node[] =>
  Option.match(decodeUnknownRecord(node), {
    onNone: (): readonly ESTree.Node[] => [],
    onSome: (record) =>
      pipe(
        Rec.toEntries(record),
        Arr.flatMap(([key, value]): readonly ESTree.Node[] => {
          if (Arr.contains(SKIPPED_KEYS, key)) {
            return [];
          }
          return extractNodesFromValue(value);
        }),
      ),
  });
