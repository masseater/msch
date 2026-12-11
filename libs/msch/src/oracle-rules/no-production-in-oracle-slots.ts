import { Array as Arr, Option, Predicate, pipe } from "effect";
import type { ESTree, Rule } from "vite-plus/lint/plugins";

import {
  collectNonDriverSlots,
  isOraclePropertyCall,
  objectPropertyOf,
  oracleOptionsObjectOf,
  patternBindingNames,
} from "./ast-walk.ts";
import { collectFileDeclarations, isReferenceIdentifier, walkReachableFrom } from "./file-graph.ts";
import type { FileDeclarations } from "./file-graph.ts";
import { isFoundationPackage, isValidOwnsEntry } from "./path-kind.ts";
import { staticStringOf, unwrapExpression } from "./static-values.ts";

/** @hime5 msch.oracle-rules.no-production-in-oracle-slots.zero */
const ZERO = 0;

/** @hime5 msch.oracle-rules.no-production-in-oracle-slots.owns-slot */
const OWNS_SLOT = "owns";

/** @hime5 msch.oracle-rules.no-production-in-oracle-slots.require-name */
const REQUIRE_NAME = "require";

/** @hime5 msch.oracle-rules.no-production-in-oracle-slots.excluded-slots */
const EXCLUDED_SLOTS: readonly string[] = [OWNS_SLOT];

/** @hime5 msch.oracle-rules.no-production-in-oracle-slots.messages */
const MESSAGES = {
  taintedBinding:
    "Oracle slots other than `driver` must not reference production or non-foundation value imports. Only `import type` and foundation packages (effect, fast-check, @tanstack/oracles) may be used outside `driver`.",
  dynamicImport:
    "Dynamic `import()` and `require()` are forbidden outside `driver` because they can load production code into the oracle specification.",
  invalidOwns:
    "oracleProperty(...) requires `owns` to be a non-empty array literal of `'src/...#<symbol>'` string literals naming the production code this oracle owns.",
} as const;

const importBindingsOf = (decl: ESTree.ImportDeclaration): readonly string[] => {
  if (decl.importKind === "type" || isFoundationPackage(decl.source.value)) {
    return [];
  }
  return pipe(
    decl.specifiers,
    Arr.flatMap((specifier): readonly string[] => {
      if (specifier.type === "ImportSpecifier" && specifier.importKind === "type") {
        return [];
      }
      return [specifier.local.name];
    }),
  );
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
      if (Option.exists(specifier, isFoundationPackage)) {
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
        value.elements.length > ZERO &&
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

/** @hime5 msch.oracle-rules.no-production-in-oracle-slots.context */
interface SlotCheckContext {
  readonly declarations: FileDeclarations;
  readonly tainted: ReadonlySet<string>;
}

const inspectSlot = (
  slot: ESTree.Node,
  ctx: SlotCheckContext,
  reportOnce: (target: ESTree.Node, message: string) => void,
): void => {
  walkReachableFrom(slot, ctx.declarations, (reachable, shadowed) => {
    if (reachable.type === "ImportExpression" || isRequireCall(reachable, shadowed)) {
      reportOnce(reachable, MESSAGES.dynamicImport);
      return true;
    }
    if (isTaintedIdentifier(reachable, shadowed, ctx.tainted)) {
      reportOnce(reachable, MESSAGES.taintedBinding);
    }
    return true;
  });
};

const inspectOracleOptions = (
  options: ESTree.ObjectExpression,
  ctx: SlotCheckContext,
  report: (target: ESTree.Node, message: string) => void,
): void => {
  if (!isValidOwnsProperty(options)) {
    const target: ESTree.Node = Option.match(objectPropertyOf(options, OWNS_SLOT), {
      onNone: () => options,
      onSome: (prop) => prop,
    });
    report(target, MESSAGES.invalidOwns);
  }
  const reported = new Set<ESTree.Node>();
  const reportOnce = (target: ESTree.Node, message: string): void => {
    if (!reported.has(target)) {
      reported.add(target);
      report(target, message);
    }
  };
  for (const slot of collectNonDriverSlots(options, EXCLUDED_SLOTS)) {
    inspectSlot(slot, ctx, reportOnce);
  }
};

/** @hime5 msch.oracle-rules.no-production-in-oracle-slots.rule */
export const noProductionInOracleSlots: Rule = {
  meta: { type: "problem" },
  create: (context) => {
    let declarations: FileDeclarations = new Map();
    let tainted: ReadonlySet<string> = new Set();
    const report = (target: ESTree.Node, message: string): void => {
      context.report({ node: target, message });
    };

    return {
      Program: (program): void => {
        declarations = collectFileDeclarations(program);
        tainted = collectTaintedBindings(program);
      },
      CallExpression: (node): void => {
        if (!isOraclePropertyCall(node)) {
          return;
        }
        const options = oracleOptionsObjectOf(node);
        if (Option.isSome(options)) {
          inspectOracleOptions(options.value, { declarations, tainted }, report);
        }
      },
    };
  },
};
