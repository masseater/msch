import { CONCRETE_BOUNDARY_GLOBALS } from "@r_masseater/msch-vocabulary";
import {
  isConcreteBoundaryMemberChain,
  isConcreteBoundaryModule,
} from "@r_masseater/msch-workspace/concrete-boundaries";
import { isValueImport, valueImportLocalNames } from "@r_masseater/msch-workspace/read-estree";
import { Array as Arr, Option, Predicate, pipe } from "effect";
import type { ESTree, Rule } from "vite-plus/lint/plugins";

import { firstAtEachNode, memberChainOf, patternBindingNames } from "./ast-walk.ts";
import type { Finding } from "./ast-walk.ts";
import {
  NOTHING_FOUND,
  collectFileDeclarations,
  foundReachableFrom,
  isReferenceIdentifier,
} from "./file-graph.ts";
import type { Visited } from "./file-graph.ts";
import { staticStringOf } from "./static-strings.ts";

/** @hime5 msch.oracle-rules.no-boundary-in-oracle-test.require-name */
const REQUIRE_NAME = "require";

const moduleMessage = (specifier: string): string =>
  `Pure oracle test files (*.test.{ts,tsx}) must not load concrete runtime boundary module '${specifier}' (even inside \`driver\`). Move runtime boundary checks to *.boundary.test.{ts,tsx}, or replace it with an in-memory abstract service.`;

const symbolMessage = (label: string): string =>
  `Pure oracle test files (*.test.{ts,tsx}) must not access concrete runtime boundary '${label}' (even inside \`driver\`). Move runtime boundary checks to *.boundary.test.{ts,tsx}, or provide an in-memory service implementation.`;

const localStatementBindingNames = (item: ESTree.Program["body"][number]): readonly string[] => {
  if (item.type === "VariableDeclaration") {
    return pipe(
      item.declarations,
      Arr.flatMap((declarator) => patternBindingNames(declarator.id)),
    );
  }
  if (
    (item.type === "FunctionDeclaration" || item.type === "ClassDeclaration") &&
    Predicate.isNotNull(item.id)
  ) {
    return [item.id.name];
  }
  return [];
};

const importedStatementBindingNames = (item: ESTree.Program["body"][number]): readonly string[] => {
  if (item.type === "ImportDeclaration" && isValueImport(item)) {
    return valueImportLocalNames(item);
  }
  return [];
};

/** @hime5 msch.oracle-rules.no-boundary-in-oracle-test.scope-bindings */
interface ScopeBindings {
  readonly local: ReadonlySet<string>;
  readonly all: ReadonlySet<string>;
}

const collectProgramBindings = (program: ESTree.Program): ScopeBindings => {
  const localNames = pipe(program.body, Arr.flatMap(localStatementBindingNames));
  const importedNames = pipe(program.body, Arr.flatMap(importedStatementBindingNames));
  return {
    local: new Set(localNames),
    all: new Set([...localNames, ...importedNames]),
  };
};

const isShadowed = (
  name: string,
  shadowed: ReadonlySet<string>,
  programBindings: ReadonlySet<string>,
): boolean => shadowed.has(name) || programBindings.has(name);

const boundaryDynamicModuleOf = (
  node: ESTree.Node,
  shadowed: ReadonlySet<string>,
  bindings: ScopeBindings,
): Option.Option<string> => {
  if (node.type === "ImportExpression") {
    return pipe(staticStringOf(node.source), Option.filter(isConcreteBoundaryModule));
  }
  if (
    node.type === "CallExpression" &&
    node.callee.type === "Identifier" &&
    node.callee.name === REQUIRE_NAME &&
    !isShadowed(REQUIRE_NAME, shadowed, bindings.all)
  ) {
    return pipe(
      Arr.head(node.arguments),
      Option.flatMap(staticStringOf),
      Option.filter(isConcreteBoundaryModule),
    );
  }
  return Option.none();
};

const boundaryMemberLabelOf = (
  node: ESTree.Node,
  shadowed: ReadonlySet<string>,
  bindings: ScopeBindings,
): Option.Option<string> => {
  if (node.type !== "MemberExpression") {
    return Option.none();
  }
  const chain = memberChainOf(node);
  const head = Arr.head(chain);
  if (Option.isNone(head) || isShadowed(head.value, shadowed, bindings.local)) {
    return Option.none();
  }
  if (!isConcreteBoundaryMemberChain(chain)) {
    return Option.none();
  }
  return Option.some(pipe(chain, Arr.join(".")));
};

const boundaryGlobalOf = (
  node: ESTree.Node,
  shadowed: ReadonlySet<string>,
  bindings: ScopeBindings,
): Option.Option<string> => {
  if (
    node.type === "Identifier" &&
    isReferenceIdentifier(node) &&
    !isShadowed(node.name, shadowed, bindings.all) &&
    Arr.contains(CONCRETE_BOUNDARY_GLOBALS, node.name)
  ) {
    return Option.some(node.name);
  }
  return Option.none();
};

/** @hime5 msch.oracle-rules.no-boundary-in-oracle-test.node-violation */
interface NodeViolation {
  readonly message: string;
  readonly descend: boolean;
}

const violationOf = (
  reachable: ESTree.Node,
  shadowed: ReadonlySet<string>,
  bindings: ScopeBindings,
): Option.Option<NodeViolation> =>
  boundaryDynamicModuleOf(reachable, shadowed, bindings).pipe(
    Option.map((specifier) => ({ message: moduleMessage(specifier), descend: true })),
    Option.orElse(() =>
      boundaryMemberLabelOf(reachable, shadowed, bindings).pipe(
        Option.map((label) => ({ message: symbolMessage(label), descend: false })),
      ),
    ),
    Option.orElse(() =>
      boundaryGlobalOf(reachable, shadowed, bindings).pipe(
        Option.map((label) => ({ message: symbolMessage(label), descend: true })),
      ),
    ),
  );

const boundaryAt =
  (bindings: ScopeBindings) =>
  (node: ESTree.Node, shadowed: ReadonlySet<string>): Visited<Finding> =>
    Option.match(violationOf(node, shadowed, bindings), {
      onNone: () => NOTHING_FOUND,
      onSome: ({ descend, message }) => ({ descend, found: Option.some({ node, message }) }),
    });

const boundaryImportsIn = (program: ESTree.Program): readonly Finding[] =>
  pipe(
    program.body,
    Arr.flatMap((item): readonly Finding[] => {
      if (
        item.type === "ImportDeclaration" &&
        isValueImport(item) &&
        isConcreteBoundaryModule(item.source.value)
      ) {
        return [{ node: item, message: moduleMessage(item.source.value) }];
      }
      return [];
    }),
  );

const boundariesIn = (program: ESTree.Program): readonly Finding[] => {
  const visit = boundaryAt(collectProgramBindings(program));
  const reached = foundReachableFrom(program, collectFileDeclarations(program), visit);
  return [...boundaryImportsIn(program), ...firstAtEachNode(reached)];
};

/** @hime5 msch.oracle-rules.no-boundary-in-oracle-test.rule */
export const noBoundaryInOracleTest: Rule = {
  meta: { type: "problem" },
  create: (context) => ({
    Program: (program): void => {
      for (const found of boundariesIn(program)) {
        context.report({ ...found });
      }
    },
  }),
};
