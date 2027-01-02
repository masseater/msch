import { TS_WRAPPER_TYPE } from "@r_masseater/msch-vocabulary";
import { unwrapExpression } from "@r_masseater/msch-workspace/read-estree";
import { Array as Arr, Option, Predicate, pipe } from "effect";
import type { ESTree, Rule } from "vite-plus/lint/plugins";

import { memberChainOf } from "./ast-walk.ts";
import type { IdentifierNode } from "./ast-walk.ts";
import { isValidProbeName } from "./path-kind.ts";
import { staticStringOf } from "./static-strings.ts";

/** @hime5 msch.oracle-rules.probe-form.probe-name */
const PROBE_NAME = "__oracleProbe";

/** @hime5 msch.oracle-rules.probe-form.global-this */
const GLOBAL_THIS = "globalThis";

/** @hime5 msch.oracle-rules.probe-form.production-literal */
const PRODUCTION = "production";

/** @hime5 msch.oracle-rules.probe-form.two-args */
const TWO_ARGS = 2;

/** @hime5 msch.oracle-rules.probe-form.node-env-dotted */
const NODE_ENV_DOTTED = "process.env.NODE_ENV";

/** @hime5 msch.oracle-rules.probe-form.message */
const MESSAGE =
  'State probes must use the build-strippable canonical form `probing && globalThis.__oracleProbe?.("package#name", condition)` (guarded by `process.env.NODE_ENV !== "production"` or a const guard derived from it) as a standalone statement with a static `"package#name"` literal.';

const isNodeEnvChain = (node: ESTree.Node): boolean =>
  pipe(memberChainOf(node), Arr.join(".")) === NODE_ENV_DOTTED;

const isNodeEnvNotProduction = (node: ESTree.Node): boolean => {
  const inner = unwrapExpression(node);
  if (inner.type !== "BinaryExpression" || inner.operator !== "!==") {
    return false;
  }
  const leftMatch =
    isNodeEnvChain(inner.left) && Option.contains(staticStringOf(inner.right), PRODUCTION);
  const rightMatch =
    isNodeEnvChain(inner.right) && Option.contains(staticStringOf(inner.left), PRODUCTION);
  return leftMatch || rightMatch;
};

const isGuardInitializer = (node: ESTree.Node): boolean => {
  const inner = unwrapExpression(node);
  if (isNodeEnvNotProduction(inner)) {
    return true;
  }
  if (inner.type === "ConditionalExpression") {
    return isNodeEnvNotProduction(inner.alternate) || isNodeEnvNotProduction(inner.consequent);
  }
  if (inner.type === "LogicalExpression" && inner.operator === "&&") {
    return isNodeEnvNotProduction(inner.left) || isNodeEnvNotProduction(inner.right);
  }
  return false;
};

const isGuardExpression = (node: ESTree.Node, guardNames: ReadonlySet<string>): boolean => {
  const inner = unwrapExpression(node);
  if (isNodeEnvNotProduction(inner)) {
    return true;
  }
  return inner.type === "Identifier" && guardNames.has(inner.name);
};

const isTypeDeclarationContext = (node: ESTree.Node): boolean => {
  let current = node.parent;
  while (Predicate.isNotNullish(current)) {
    if (
      current.type === "TSModuleDeclaration" ||
      current.type === "TSInterfaceDeclaration" ||
      current.type === "TSTypeAliasDeclaration" ||
      current.type === "TSPropertySignature"
    ) {
      return true;
    }
    current = current.parent;
  }
  return false;
};

const globalThisMemberOf = (probeId: IdentifierNode): Option.Option<ESTree.MemberExpression> => {
  const member = probeId.parent;
  if (Predicate.isNullish(member) || member.type !== "MemberExpression") {
    return Option.none();
  }
  const isGlobal = member.object.type === "Identifier" && member.object.name === GLOBAL_THIS;
  if (!member.computed && member.property === probeId && isGlobal) {
    return Option.some(member);
  }
  return Option.none();
};

const optionalTwoArgCallOf = (
  member: ESTree.MemberExpression,
): Option.Option<ESTree.CallExpression> => {
  const call = member.parent;
  if (Predicate.isNullish(call) || call.type !== "CallExpression") {
    return Option.none();
  }
  if (call.callee === member && call.optional && call.arguments.length === TWO_ARGS) {
    return Option.some(call);
  }
  return Option.none();
};

const hasValidProbeLabel = (call: ESTree.CallExpression): boolean =>
  pipe(Arr.head(call.arguments), Option.flatMap(staticStringOf), Option.exists(isValidProbeName));

const optionalProbeCallOf = (probeId: IdentifierNode): Option.Option<ESTree.CallExpression> =>
  pipe(
    globalThisMemberOf(probeId),
    Option.flatMap(optionalTwoArgCallOf),
    Option.filter(hasValidProbeLabel),
  );

const isGuardedByIfStatement = (
  stmt: ESTree.ExpressionStatement,
  guardNames: ReadonlySet<string>,
): boolean => {
  const { parent } = stmt;
  if (Predicate.isNullish(parent)) {
    return false;
  }
  if (parent.type === "IfStatement" && parent.consequent === stmt) {
    return isGuardExpression(parent.test, guardNames);
  }
  if (parent.type === "BlockStatement") {
    const outer = parent.parent;
    return (
      Predicate.isNotNullish(outer) &&
      outer.type === "IfStatement" &&
      outer.consequent === parent &&
      isGuardExpression(outer.test, guardNames)
    );
  }
  return false;
};

const isGuardedProbeContainer = (
  callContainer: ESTree.Node,
  guardNames: ReadonlySet<string>,
): boolean => {
  const { parent } = callContainer;
  if (Predicate.isNullish(parent)) {
    return false;
  }
  if (
    parent.type === "LogicalExpression" &&
    parent.operator === "&&" &&
    parent.right === callContainer &&
    isGuardExpression(parent.left, guardNames) &&
    Predicate.isNotNullish(parent.parent) &&
    parent.parent.type === "ExpressionStatement"
  ) {
    return true;
  }
  if (parent.type === "ExpressionStatement") {
    return isGuardedByIfStatement(parent, guardNames);
  }
  return false;
};

const isCanonicalProbeCall = (
  probeId: IdentifierNode,
  guardNames: ReadonlySet<string>,
): boolean => {
  const call = optionalProbeCallOf(probeId);
  if (Option.isNone(call)) {
    return false;
  }
  let container: ESTree.Node = call.value;
  if (
    Predicate.isNotNullish(call.value.parent) &&
    call.value.parent.type === TS_WRAPPER_TYPE.chainExpression
  ) {
    container = call.value.parent;
  }
  return isGuardedProbeContainer(container, guardNames);
};

const guardNamesInProgram = (program: ESTree.Program): readonly string[] =>
  pipe(
    program.body,
    Arr.flatMap((item): readonly string[] => {
      if (item.type !== "VariableDeclaration") {
        return [];
      }
      return pipe(
        item.declarations,
        Arr.flatMap((decl): readonly string[] => {
          if (
            decl.id.type === "Identifier" &&
            Predicate.isNotNull(decl.init) &&
            isGuardInitializer(decl.init)
          ) {
            return [decl.id.name];
          }
          return [];
        }),
      );
    }),
  );

/** @hime5 msch.oracle-rules.probe-form.rule */
export const probeForm: Rule = {
  meta: { type: "problem" },
  create: (context) => {
    const guardNames = new Set<string>();

    return {
      Program: (program): void => {
        for (const name of guardNamesInProgram(program)) {
          guardNames.add(name);
        }
      },
      VariableDeclarator: (node): void => {
        if (
          node.id.type === "Identifier" &&
          Predicate.isNotNull(node.init) &&
          isGuardInitializer(node.init)
        ) {
          guardNames.add(node.id.name);
        }
      },
      Identifier: (node): void => {
        if (node.name !== PROBE_NAME || isTypeDeclarationContext(node)) {
          return;
        }
        if (!isCanonicalProbeCall(node, guardNames)) {
          context.report({ node, message: MESSAGE });
        }
      },
    };
  },
};
