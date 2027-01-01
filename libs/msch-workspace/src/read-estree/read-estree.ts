import { TS_WRAPPER_TYPES } from "@r_masseater/msch-vocabulary";
import { Array as Arr, Option, Predicate, Record as Rec, Schema, pipe } from "effect";
import type { ESTree } from "vite-plus/lint/plugins";

/** @hime5 msch.read-estree.default-import */
const DEFAULT_IMPORT = "default";

/** @hime5 msch.read-estree.namespace-import */
const NAMESPACE_IMPORT = "*";

/** @hime5 msch.read-estree.no-expressions */
const NO_EXPRESSIONS = 0;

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

const isEstreeNode = Predicate.compose(
  Predicate.hasProperty("type"),
  (value): value is ESTree.Node => Predicate.isString(value.type),
);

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

export const nodesHeldBy = (value: unknown): readonly ESTree.Node[] => {
  if (isEstreeNode(value)) {
    return [value];
  }
  if (Arr.isArray(value)) {
    return pipe(value, Arr.filter(isEstreeNode));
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
          return nodesHeldBy(value);
        }),
      ),
  });

/** @hime5 msch.read-estree.wrapper-set */
const WRAPPER_SET: ReadonlySet<string> = new Set(TS_WRAPPER_TYPES);

type WrapperNode = Extract<ESTree.Node, { readonly type: (typeof TS_WRAPPER_TYPES)[number] }>;

const isWrapperNode = (node: ESTree.Node): node is WrapperNode => WRAPPER_SET.has(node.type);

const unwrapOnce = (node: ESTree.Node): Option.Option<ESTree.Node> => {
  if (isWrapperNode(node)) {
    return Option.some(node.expression);
  }
  return Option.none();
};

export const unwrapExpression = (node: ESTree.Node): ESTree.Node => {
  let current = node;
  let next = unwrapOnce(current);
  while (Option.isSome(next)) {
    current = next.value;
    next = unwrapOnce(current);
  }
  return current;
};
