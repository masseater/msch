import { parseScript } from "@r_masseater/msch-workspace/parse-script";
import { afterPrefix, segments } from "@r_masseater/quinvaro";
import {
  Array as Arr,
  Effect,
  Option,
  Predicate,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";

/** @hime5 msch.test-references.first */
const FIRST = 1;

/** @hime5 msch.test-references.relative-prefix */
const RELATIVE_PREFIX = "./";

/** @hime5 msch.test-references.references */
export interface References {
  readonly siblings: readonly string[];
  readonly specifiers: readonly string[];
}

/** @hime5 msch.test-references.empty */
const EMPTY_REFERENCES: References = { siblings: [], specifiers: [] };

const literalString = (node: unknown): Option.Option<string> => {
  if (
    Predicate.isReadonlyObject(node) &&
    node["type"] === "Literal" &&
    Predicate.isString(node["value"])
  ) {
    return Option.some(node["value"]);
  }
  return Option.none();
};

const memberObjectNamed = (
  node: unknown,
  propName: string,
): Option.Option<Readonly<Record<string, unknown>>> => {
  if (
    Predicate.isReadonlyObject(node) &&
    node["type"] === "MemberExpression" &&
    node["computed"] !== true &&
    Predicate.isReadonlyObject(node["object"]) &&
    Predicate.isReadonlyObject(node["property"]) &&
    node["property"]["type"] === "Identifier" &&
    node["property"]["name"] === propName
  ) {
    return Option.some(node["object"]);
  }
  return Option.none();
};

const isExternalSpecifier = (specifier: string): boolean =>
  Str.isNonEmpty(specifier) && !Str.startsWith(".")(specifier) && !Str.startsWith("#")(specifier);

const relativeSegmentOf = (text: string): Option.Option<string> =>
  pipe(
    afterPrefix(RELATIVE_PREFIX)(text),
    Option.map((rest) => Arr.headNonEmpty(segments(rest))),
    Option.filter(Str.isNonEmpty),
  );

const dirnameSiblings = (args: readonly unknown[]): readonly string[] =>
  pipe(
    args,
    Arr.map((arg, index) => {
      if (
        !Option.exists(memberObjectNamed(arg, "dirname"), (obj) => obj["type"] === "MetaProperty")
      ) {
        return Option.none();
      }
      return pipe(
        Arr.get(args, index + FIRST),
        Option.flatMap(literalString),
        Option.filter((value) => Str.isNonEmpty(value) && !Str.includes("/")(value)),
      );
    }),
    Arr.getSomes,
  );

const callReferences = (node: Readonly<Record<string, unknown>>): References => {
  const rawArgs = node["arguments"];
  if (node["type"] !== "CallExpression" || !Arr.isArray(rawArgs)) {
    return EMPTY_REFERENCES;
  }
  const isViMock = Option.exists(
    memberObjectNamed(node["callee"], "mock"),
    (obj) => obj["type"] === "Identifier" && obj["name"] === "vi",
  );
  const specifiers = pipe(
    Arr.head(rawArgs),
    Option.filter(() => isViMock),
    Option.flatMap(literalString),
    Option.filter(isExternalSpecifier),
    Option.toArray,
  );
  return { siblings: dirnameSiblings(rawArgs), specifiers };
};

const moduleSpecifierOf = (node: Readonly<Record<string, unknown>>): Option.Option<string> => {
  const { type, source } = node;
  if (!Predicate.isReadonlyObject(source) || !Predicate.isString(source["value"])) {
    return Option.none();
  }
  const isModule =
    type === "ImportDeclaration" ||
    type === "ExportNamedDeclaration" ||
    type === "ExportAllDeclaration" ||
    (type === "ImportExpression" && source["type"] === "Literal");
  return Option.liftPredicate(source["value"], (value) => isModule && isExternalSpecifier(value));
};

const directSiblingOf = (node: Readonly<Record<string, unknown>>): Option.Option<string> => {
  if (node["type"] === "Literal" && Predicate.isString(node["value"])) {
    return relativeSegmentOf(node["value"]);
  }
  if (node["type"] === "TemplateElement" && Predicate.isReadonlyObject(node["value"])) {
    const { raw } = node["value"];
    if (Predicate.isString(raw)) {
      return relativeSegmentOf(raw);
    }
  }
  return Option.none();
};

const mergeReferences = (items: readonly References[]): References => ({
  siblings: pipe(
    items,
    Arr.flatMap(({ siblings }) => siblings),
  ),
  specifiers: pipe(
    items,
    Arr.flatMap(({ specifiers }) => specifiers),
  ),
});

const collectReferences = (node: unknown): References => {
  if (Arr.isArray(node)) {
    return mergeReferences(pipe(node, Arr.map(collectReferences)));
  }
  if (!Predicate.isReadonlyObject(node)) {
    return EMPTY_REFERENCES;
  }
  const direct: References = {
    siblings: Option.toArray(directSiblingOf(node)),
    specifiers: Option.toArray(moduleSpecifierOf(node)),
  };
  return mergeReferences([
    direct,
    callReferences(node),
    ...pipe(Rec.values(node), Arr.map(collectReferences)),
  ]);
};

/** @internal */
export const referencesIn = (file: string, source: string): Effect.Effect<References> =>
  Effect.promise(() => parseScript(file, source)).pipe(
    Effect.map(({ program }) => collectReferences(program)),
  );
