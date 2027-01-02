import { FOUNDATION_PACKAGE } from "@r_masseater/msch-vocabulary";
import {
  childNodesOf,
  importedName,
  unwrapExpression,
} from "@r_masseater/msch-workspace/read-estree";
import { Array as Arr, Option, Predicate, pipe } from "effect";
import type { ESTree, Rule } from "vite-plus/lint/plugins";

import {
  calleeChainOf,
  isNonEmptyStringValue,
  isOraclePropertyCall,
  objectPropertyOf,
  oracleOptionsObjectOf,
} from "./ast-walk.ts";
import type { Finding } from "./ast-walk.ts";
import { collectFileDeclarations, resolveLocalNode } from "./file-graph.ts";
import type { FileDeclarations } from "./file-graph.ts";

/** @hime5 msch.oracle-rules.oracle-file-only.vacant */
const VACANT = 0;

/** @hime5 msch.oracle-rules.oracle-file-only.banned-roots */
const BANNED_TEST_ROOTS: readonly string[] = ["test", "it", "describe", "suite", "bench", "layer"];

/** @hime5 msch.oracle-rules.oracle-file-only.allowed-type-roots */
const ALLOWED_TYPE_ROOTS: readonly string[] = ["expectTypeOf", "assertType"];

/** @hime5 msch.oracle-rules.oracle-file-only.banned-fc-methods */
const BANNED_FC_METHODS: readonly string[] = ["assert", "check", "pre", "prop"];

/** @hime5 msch.oracle-rules.oracle-file-only.fc-packages */
const FC_PACKAGES: readonly string[] = [FOUNDATION_PACKAGE.fastCheck, "@fast-check/vitest"];

/** @hime5 msch.oracle-rules.oracle-file-only.fc-imported-runners */
const FC_IMPORTED_RUNNERS: readonly string[] = ["assert", "check", "pre", "testProp"];

/** @hime5 msch.oracle-rules.oracle-file-only.prop-method */
const PROP_METHOD = "prop";

/** @hime5 msch.oracle-rules.oracle-file-only.fc-root */
const FC_ROOT = "fc";

/** @hime5 msch.oracle-rules.oracle-file-only.snapshot-matchers */
const SNAPSHOT_MATCHERS: readonly string[] = [
  "toMatchSnapshot",
  "toMatchInlineSnapshot",
  "toThrowErrorMatchingSnapshot",
  "toThrowErrorMatchingInlineSnapshot",
  "toMatchFileSnapshot",
];

/** @hime5 msch.oracle-rules.oracle-file-only.law-fields */
const REQUIRED_LAW_FIELDS: readonly string[] = ["statement", "authority", "limits"];

/** @hime5 msch.oracle-rules.oracle-file-only.law-slot */
const LAW_SLOT = "law";

/** @hime5 msch.oracle-rules.oracle-file-only.member-name */
const MEMBER_NAME = 1;

/** @hime5 msch.oracle-rules.oracle-file-only.messages */
const MESSAGES = {
  rawTest:
    "Oracle test files (*.test.{ts,tsx}) must not use raw test/it/describe/suite/bench/layer registrations. Express behavioral laws via oracleProperty({ ... }) or move runtime boundary checks to *.boundary.test.{ts,tsx}.",
  rawFastCheck:
    "Oracle test files must not call fc.assert, fc.check, fc.pre, or .prop directly. Pass fast-check arbitraries inside oracleProperty({ histories: ... }) so shrinking, replay, and coverage stay managed.",
  snapshot:
    "Snapshot matchers are forbidden in oracle test files. Assert explicit behavioral laws via oracleProperty({ model, check, ... }).",
  disallowedTopLevel:
    "Oracle test files (*.test.{ts,tsx}) only allow top-level oracleProperty({ ... }) registrations and expectTypeOf / assertType assertions.",
  missingOptions:
    "oracleProperty(...) must receive an options object literal with a law: { statement, authority, limits } object.",
  invalidLaw:
    "oracleProperty(...) requires a law: { statement, authority, limits } object with non-empty statement, authority, and limits fields (do not use prose block comments).",
} as const;

const collectFcRunnerBindings = (program: ESTree.Program): ReadonlySet<string> =>
  new Set(
    pipe(
      program.body,
      Arr.flatMap((item): readonly string[] => {
        if (
          item.type !== "ImportDeclaration" ||
          item.importKind === "type" ||
          !Arr.contains(FC_PACKAGES, item.source.value)
        ) {
          return [];
        }
        return pipe(
          item.specifiers,
          Arr.flatMap((specifier): readonly string[] => {
            if (
              specifier.type === "ImportSpecifier" &&
              specifier.importKind !== "type" &&
              Arr.contains(FC_IMPORTED_RUNNERS, importedName(specifier))
            ) {
              return [specifier.local.name];
            }
            return [];
          }),
        );
      }),
    ),
  );

const hasValidLawField = (obj: ESTree.ObjectExpression, field: string): boolean =>
  pipe(
    objectPropertyOf(obj, field),
    Option.exists((prop) => isNonEmptyStringValue(prop.value)),
  );

const hasValidLawObject = (obj: ESTree.ObjectExpression, declarations: FileDeclarations): boolean =>
  pipe(
    objectPropertyOf(obj, LAW_SLOT),
    Option.map((prop) => resolveLocalNode(declarations, prop.value)),
    Option.exists(
      (resolved) =>
        resolved.type === "ObjectExpression" &&
        pipe(
          REQUIRED_LAW_FIELDS,
          Arr.every((field) => hasValidLawField(resolved, field)),
        ),
    ),
  );

const isInnerCurriedCall = (node: ESTree.CallExpression): boolean => {
  const { parent } = node;
  return (
    Predicate.isNotNullish(parent) && parent.type === "CallExpression" && parent.callee === node
  );
};

const memberPropertyNameOf = (callee: ESTree.Node): Option.Option<string> => {
  if (
    callee.type === "MemberExpression" &&
    !callee.computed &&
    callee.property.type === "Identifier"
  ) {
    return Option.some(callee.property.name);
  }
  return Option.none();
};

const bannedTailMessageOf = (
  chain: readonly string[],
  callee: ESTree.Node,
): Option.Option<string> => {
  const tail = Option.orElse(Arr.last(chain), () => memberPropertyNameOf(callee));
  if (Option.contains(tail, PROP_METHOD)) {
    return Option.some(MESSAGES.rawFastCheck);
  }
  if (Option.exists(tail, (name) => Arr.contains(SNAPSHOT_MATCHERS, name))) {
    return Option.some(MESSAGES.snapshot);
  }
  return Option.none();
};

const bannedCallMessageOf = (
  node: ESTree.CallExpression,
  fcRunnerBindings: ReadonlySet<string>,
): Option.Option<string> => {
  const chain = calleeChainOf(node.callee);
  const root = Arr.head(chain);
  if (Option.exists(root, (name) => Arr.contains(BANNED_TEST_ROOTS, name))) {
    return Option.some(MESSAGES.rawTest);
  }
  if (Option.exists(root, (name) => fcRunnerBindings.has(name))) {
    return Option.some(MESSAGES.rawFastCheck);
  }
  const second = Arr.get(chain, MEMBER_NAME);
  if (
    Option.contains(root, FC_ROOT) &&
    Option.exists(second, (name) => Arr.contains(BANNED_FC_METHODS, name))
  ) {
    return Option.some(MESSAGES.rawFastCheck);
  }
  return bannedTailMessageOf(chain, node.callee);
};

const isAllowedTopLevelExpression = (node: ESTree.Node): boolean => {
  const inner = unwrapExpression(node);
  if (inner.type !== "CallExpression") {
    return false;
  }
  if (isOraclePropertyCall(inner)) {
    return true;
  }
  return Option.exists(Arr.head(calleeChainOf(inner.callee)), (name) =>
    Arr.contains(ALLOWED_TYPE_ROOTS, name),
  );
};

const hasBannedCallInside = (root: ESTree.Node, fcRunnerBindings: ReadonlySet<string>): boolean => {
  const stack: ESTree.Node[] = [root];
  while (stack.length > VACANT) {
    const current = stack.pop();
    if (Predicate.isNotUndefined(current)) {
      if (
        current.type === "CallExpression" &&
        !isOraclePropertyCall(current) &&
        !isInnerCurriedCall(current) &&
        Option.isSome(bannedCallMessageOf(current, fcRunnerBindings))
      ) {
        return true;
      }
      stack.push(...childNodesOf(current));
    }
  }
  return false;
};

const disallowedStatementsIn = (
  program: ESTree.Program,
  fcRunnerBindings: ReadonlySet<string>,
): readonly Finding[] =>
  pipe(
    program.body,
    Arr.filter(
      (item) =>
        item.type === "ExpressionStatement" &&
        !isAllowedTopLevelExpression(item.expression) &&
        !hasBannedCallInside(item.expression, fcRunnerBindings),
    ),
    Arr.map((node) => ({ node, message: MESSAGES.disallowedTopLevel })),
  );

const invalidOracleCall = (
  node: ESTree.CallExpression,
  declarations: FileDeclarations,
): Option.Option<Finding> =>
  Option.match(oracleOptionsObjectOf(node), {
    onNone: () => Option.some({ node, message: MESSAGES.missingOptions }),
    onSome: (options): Option.Option<Finding> => {
      if (hasValidLawObject(options, declarations)) {
        return Option.none();
      }
      return Option.some({ node: options, message: MESSAGES.invalidLaw });
    },
  });

/** @hime5 msch.oracle-rules.oracle-file-only.names */
interface FileNames {
  readonly declarations: FileDeclarations;
  readonly fcRunnerBindings: ReadonlySet<string>;
}

const problemAt = (
  node: ESTree.CallExpression,
  { declarations, fcRunnerBindings }: FileNames,
): Option.Option<Finding> => {
  if (isOraclePropertyCall(node)) {
    return invalidOracleCall(node, declarations);
  }
  if (isInnerCurriedCall(node)) {
    return Option.none();
  }
  return pipe(
    bannedCallMessageOf(node, fcRunnerBindings),
    Option.map((message) => ({ node, message })),
  );
};

/** @hime5 msch.oracle-rules.oracle-file-only.rule */
export const oracleFileOnly: Rule = {
  meta: { type: "problem" },
  create: (context) => {
    let declarations: FileDeclarations = new Map();
    let fcRunnerBindings: ReadonlySet<string> = new Set();

    return {
      Program: (program): void => {
        declarations = collectFileDeclarations(program);
        fcRunnerBindings = collectFcRunnerBindings(program);
        for (const found of disallowedStatementsIn(program, fcRunnerBindings)) {
          context.report({ ...found });
        }
      },
      CallExpression: (node): void => {
        const found = problemAt(node, { declarations, fcRunnerBindings });
        if (Option.isSome(found)) {
          context.report({ ...found.value });
        }
      },
    };
  },
};
