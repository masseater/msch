import { JSX_MODULE_EXTENSIONS, SCRIPT_LANGUAGE } from "@r_masseater/msch-vocabulary";
import { afterPrefix, segments } from "@r_masseater/quinvaro";
import { Array as Arr, Option, Predicate, Record as Rec, String as Str, pipe } from "effect";
import { extname } from "pathe";
import { parse } from "rolldown/utils";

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

/** @internal */
export const collectReferences = (node: unknown): References => {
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

const jsxModuleSuffixes = (suffix: string): readonly string[] =>
  pipe(JSX_MODULE_EXTENSIONS, Arr.filter(Str.endsWith(suffix)));

/** @hime5 msch.test-references.tsx-extensions */
const TSX_EXTENSIONS = new Set<string>([".tsx", ...jsxModuleSuffixes("tsx")]);

/** @hime5 msch.test-references.jsx-extensions */
const JSX_EXTENSIONS = new Set<string>([".jsx", ...jsxModuleSuffixes("jsx")]);

/** @internal */
export const parseScript = (file: string, source: string): ReturnType<typeof parse> => {
  const extension = extname(file);
  if (TSX_EXTENSIONS.has(extension)) {
    return parse(file, source, { lang: SCRIPT_LANGUAGE.tsx });
  }
  if (JSX_EXTENSIONS.has(extension)) {
    return parse(file, source, { lang: SCRIPT_LANGUAGE.javascript });
  }
  if (extension === ".js" || extension === ".mjs" || extension === ".cjs") {
    return parse(file, source, { lang: "js" });
  }
  return parse(file, source, { lang: SCRIPT_LANGUAGE.typescript });
};
