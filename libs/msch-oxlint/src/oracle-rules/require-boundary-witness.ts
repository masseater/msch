import { CONCRETE_BOUNDARY_GLOBALS } from "@r_masseater/msch-vocabulary";
import {
  isConcreteBoundaryMemberChain,
  isConcreteBoundaryModule,
} from "@r_masseater/msch-workspace/concrete-boundaries";
import { valueImportLocalNames } from "@r_masseater/msch-workspace/read-estree";
import { Array as Arr, Option, Predicate, pipe } from "effect";
import type { ESTree, Rule } from "vite-plus/lint/plugins";

import { calleeChainOf, memberChainOf } from "./ast-walk.ts";
import { collectFileDeclarations, isReferenceIdentifier, walkReachableFrom } from "./file-graph.ts";
import type { FileDeclarations } from "./file-graph.ts";
import { unwrapExpression } from "./static-values.ts";

/** @hime5 msch.oracle-rules.require-boundary-witness.zero */
const ZERO = 0;

/** @hime5 msch.oracle-rules.require-boundary-witness.test-roots */
const TEST_ROOTS: readonly string[] = ["test", "it"];

/** @hime5 msch.oracle-rules.require-boundary-witness.layer-root */
const LAYER_ROOT = "layer";

/** @hime5 msch.oracle-rules.require-boundary-witness.message */
const MESSAGE =
  "Boundary test case in `*.boundary.test.{ts,tsx}` does not reach any concrete boundary witness (Workers/server runtime, browser/bundler, OS process/network/native addon, or external corpus file read; abstract in-memory services do not count). Exercise a real runtime boundary or move pure logic tests into `*.test.{ts,tsx}` as an `oracleProperty`.";

const importBoundaryNames = (item: ESTree.Program["body"][number]): readonly string[] => {
  if (
    item.type !== "ImportDeclaration" ||
    item.importKind === "type" ||
    !isConcreteBoundaryModule(item.source.value)
  ) {
    return [];
  }
  return valueImportLocalNames(item);
};

const collectBoundaryBindings = (program: ESTree.Program): ReadonlySet<string> =>
  new Set(pipe(program.body, Arr.flatMap(importBoundaryNames)));

const extractTestCallback = (node: ESTree.CallExpression): Option.Option<ESTree.Node> => {
  const { parent } = node;
  if (
    Predicate.isNotNullish(parent) &&
    parent.type === "CallExpression" &&
    unwrapExpression(parent.callee) === node
  ) {
    return Option.none();
  }
  return pipe(
    Arr.reverse(node.arguments),
    Arr.findFirst((arg) => {
      const inner = unwrapExpression(arg);
      return inner.type === "ArrowFunctionExpression" || inner.type === "FunctionExpression";
    }),
  );
};

const layerArgsOfAncestor = (ancestor: ESTree.Node): readonly ESTree.Node[] => {
  if (ancestor.type !== "CallExpression") {
    return [];
  }
  const innerCallee = unwrapExpression(ancestor.callee);
  if (innerCallee.type !== "CallExpression") {
    return [];
  }
  if (!Option.contains(Arr.head(calleeChainOf(innerCallee.callee)), LAYER_ROOT)) {
    return [];
  }
  return innerCallee.arguments;
};

const enclosingLayerArgsOf = (node: ESTree.Node): readonly ESTree.Node[] => {
  const collected: ESTree.Node[] = [];
  let current = Option.fromNullishOr(node.parent);
  while (Option.isSome(current)) {
    collected.push(...layerArgsOfAncestor(current.value));
    if (current.value.type === "AssignmentExpression") {
      collected.push(current.value.left);
    }
    current = Option.fromNullishOr(current.value.parent);
  }
  return collected;
};

const isBoundaryMember = (node: ESTree.Node, shadowed: ReadonlySet<string>): boolean => {
  if (node.type !== "MemberExpression") {
    return false;
  }
  const chain = memberChainOf(node);
  const head = Arr.head(chain);
  if (Option.isNone(head) || shadowed.has(head.value)) {
    return false;
  }
  return isConcreteBoundaryMemberChain(chain);
};

const isBoundaryIdentifier = (
  node: ESTree.Node,
  shadowed: ReadonlySet<string>,
  boundaryBindings: ReadonlySet<string>,
): boolean => {
  if (node.type !== "Identifier" || !isReferenceIdentifier(node) || shadowed.has(node.name)) {
    return false;
  }
  return boundaryBindings.has(node.name) || Arr.contains(CONCRETE_BOUNDARY_GLOBALS, node.name);
};

const rootReachesWitness = (
  root: ESTree.Node,
  declarations: FileDeclarations,
  boundaryBindings: ReadonlySet<string>,
): boolean => {
  const witnesses: boolean[] = [];
  walkReachableFrom(root, declarations, (reachable, shadowed) => {
    if (witnesses.length > ZERO) {
      return false;
    }
    if (
      isBoundaryMember(reachable, shadowed) ||
      isBoundaryIdentifier(reachable, shadowed, boundaryBindings)
    ) {
      witnesses.push(true);
      return false;
    }
    return true;
  });
  return witnesses.length > ZERO;
};

const testReachesWitness = (
  testCall: ESTree.CallExpression,
  declarations: FileDeclarations,
  boundaryBindings: ReadonlySet<string>,
): boolean =>
  Option.match(extractTestCallback(testCall), {
    onNone: () => true,
    onSome: (testBody) =>
      pipe(
        [testBody, ...enclosingLayerArgsOf(testCall)],
        Arr.some((root) => rootReachesWitness(root, declarations, boundaryBindings)),
      ),
  });

/** @hime5 msch.oracle-rules.require-boundary-witness.rule */
export const requireBoundaryWitness: Rule = {
  meta: { type: "problem" },
  create: (context) => {
    let declarations: FileDeclarations = new Map();
    let boundaryBindings: ReadonlySet<string> = new Set();

    return {
      Program: (program): void => {
        declarations = collectFileDeclarations(program);
        boundaryBindings = collectBoundaryBindings(program);
      },
      CallExpression: (node): void => {
        const root = Arr.head(calleeChainOf(node.callee));
        if (!Option.exists(root, (name) => Arr.contains(TEST_ROOTS, name))) {
          return;
        }
        if (!testReachesWitness(node, declarations, boundaryBindings)) {
          context.report({ node, message: MESSAGE });
        }
      },
    };
  },
};
