import { unwrapExpression, valueImportLocalNames } from "@r_masseater/msch-workspace/read-estree";
import { Array as Arr, Option, Predicate, pipe } from "effect";
import type { ESTree, Rule } from "vite-plus/lint/plugins";

import {
  collectNonDriverSlots,
  firstAtEachNode,
  objectPropertyOf,
  patternBindingNames,
} from "./ast-walk.ts";
import type { Finding } from "./ast-walk.ts";
import {
  NOTHING_FOUND,
  collectFileDeclarations,
  foundReachableFrom,
  isReferenceIdentifier,
} from "./file-graph.ts";
import type { Visited } from "./file-graph.ts";
import { optionsRuleOf } from "./options-rule.ts";
import { isFoundationPackage, isTestFixtureSpecifier, isValidOwnsEntry } from "./path-kind.ts";
import { staticStringOf } from "./static-strings.ts";

/** @hime5 msch.oracle-rules.no-production-in-oracle-slots.vacant */
const VACANT = 0;

/** @hime5 msch.oracle-rules.no-production-in-oracle-slots.owns-slot */
const OWNS_SLOT = "owns";

/** @hime5 msch.oracle-rules.no-production-in-oracle-slots.require-name */
const REQUIRE_NAME = "require";

/** @hime5 msch.oracle-rules.no-production-in-oracle-slots.excluded-slots */
const EXCLUDED_SLOTS: readonly string[] = [OWNS_SLOT];

/** @hime5 msch.oracle-rules.no-production-in-oracle-slots.messages */
const MESSAGES = {
  taintedBinding:
    "Oracle slots other than `driver` must not reference production or non-foundation value imports. Only `import type`, foundation packages (effect, fast-check, @tanstack/oracles), and pure `<name>.test.fixture.ts` values may be used outside `driver`.",
  dynamicImport:
    "Dynamic `import()` and `require()` are forbidden outside `driver` because they can load production code into the oracle specification.",
  invalidOwns:
    "oracleProperty(...) requires `owns` to be a non-empty array literal of `'src/...#<symbol>'` string literals naming the production code this oracle owns.",
} as const;

const isAllowedOracleImport = (specifier: string): boolean =>
  isFoundationPackage(specifier) || isTestFixtureSpecifier(specifier);

const importBindingsOf = (decl: ESTree.ImportDeclaration): readonly string[] => {
  if (decl.importKind === "type" || isAllowedOracleImport(decl.source.value)) {
    return [];
  }
  return valueImportLocalNames(decl);
};

const requireBindingsOf = (decl: ESTree.VariableDeclaration): readonly string[] =>
  pipe(
    decl.declarations,
    Arr.flatMap((declarator): readonly string[] => {
      const { init } = declarator;
      if (Predicate.isNull(init)) {
        return [];
      }
      const unwrapped = unwrapExpression(init);
      if (
        unwrapped.type !== "CallExpression" ||
        unwrapped.callee.type !== "Identifier" ||
        unwrapped.callee.name !== REQUIRE_NAME
      ) {
        return [];
      }
      const specifier = pipe(Arr.head(unwrapped.arguments), Option.flatMap(staticStringOf));
      if (Option.exists(specifier, isAllowedOracleImport)) {
        return [];
      }
      return patternBindingNames(declarator.id);
    }),
  );

const collectTaintedBindings = (program: ESTree.Program): ReadonlySet<string> =>
  new Set(
    pipe(
      program.body,
      Arr.flatMap((item): readonly string[] => {
        if (item.type === "ImportDeclaration") {
          return importBindingsOf(item);
        }
        if (item.type === "VariableDeclaration") {
          return requireBindingsOf(item);
        }
        return [];
      }),
    ),
  );

const isValidOwnsElement = (element: ESTree.ArrayExpression["elements"][number]): boolean => {
  if (Predicate.isNull(element) || element.type === "SpreadElement") {
    return false;
  }
  return pipe(staticStringOf(element), Option.exists(isValidOwnsEntry));
};

const isValidOwnsProperty = (options: ESTree.ObjectExpression): boolean =>
  pipe(
    objectPropertyOf(options, OWNS_SLOT),
    Option.map((prop) => unwrapExpression(prop.value)),
    Option.exists(
      (value) =>
        value.type === "ArrayExpression" &&
        value.elements.length > VACANT &&
        pipe(value.elements, Arr.every(isValidOwnsElement)),
    ),
  );

const isRequireCall = (node: ESTree.Node, shadowed: ReadonlySet<string>): boolean =>
  node.type === "CallExpression" &&
  node.callee.type === "Identifier" &&
  node.callee.name === REQUIRE_NAME &&
  !shadowed.has(REQUIRE_NAME);

const isTaintedIdentifier = (
  node: ESTree.Node,
  shadowed: ReadonlySet<string>,
  tainted: ReadonlySet<string>,
): boolean =>
  node.type === "Identifier" &&
  isReferenceIdentifier(node) &&
  !shadowed.has(node.name) &&
  tainted.has(node.name);

const productionAt =
  (tainted: ReadonlySet<string>) =>
  (node: ESTree.Node, shadowed: ReadonlySet<string>): Visited<Finding> => {
    if (node.type === "ImportExpression" || isRequireCall(node, shadowed)) {
      return { descend: true, found: Option.some({ node, message: MESSAGES.dynamicImport }) };
    }
    if (isTaintedIdentifier(node, shadowed, tainted)) {
      return { descend: true, found: Option.some({ node, message: MESSAGES.taintedBinding }) };
    }
    return NOTHING_FOUND;
  };

const invalidOwnsIn = (options: ESTree.ObjectExpression): readonly Finding[] => {
  if (isValidOwnsProperty(options)) {
    return [];
  }
  const node: ESTree.Node = Option.match(objectPropertyOf(options, OWNS_SLOT), {
    onNone: () => options,
    onSome: (prop) => prop,
  });
  return [{ node, message: MESSAGES.invalidOwns }];
};

/** @hime5 msch.oracle-rules.no-production-in-oracle-slots.rule */
export const noProductionInOracleSlots: Rule = optionsRuleOf((program) => {
  const declarations = collectFileDeclarations(program);
  const visit = productionAt(collectTaintedBindings(program));
  return (options) => [
    ...invalidOwnsIn(options),
    ...pipe(
      collectNonDriverSlots(options, EXCLUDED_SLOTS),
      Arr.flatMap((slot) => foundReachableFrom(slot, declarations, visit)),
      firstAtEachNode,
    ),
  ];
});
