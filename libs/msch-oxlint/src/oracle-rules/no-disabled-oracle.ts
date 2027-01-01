import { unwrapExpression } from "@r_masseater/msch-workspace/read-estree";
import { Array as Arr, Option, Predicate, pipe } from "effect";
import type { ESTree, Rule } from "vite-plus/lint/plugins";

import {
  calleeChainOf,
  isOraclePropertyCall,
  objectPropertyOf,
  oracleOptionsObjectOf,
} from "./ast-walk.ts";
import type { Finding } from "./ast-walk.ts";
import { collectConstNumbers, staticNumberOf } from "./static-values.ts";

/** @hime5 msch.oracle-rules.no-disabled-oracle.min-trials */
const MIN_TRIALS = 100;

/** @hime5 msch.oracle-rules.no-disabled-oracle.registration-roots */
const REGISTRATION_ROOTS: readonly string[] = [
  "oracleProperty",
  "test",
  "it",
  "describe",
  "suite",
  "bench",
  "layer",
];

/** @hime5 msch.oracle-rules.no-disabled-oracle.suite-roots */
const SUITE_ROOTS: readonly string[] = ["describe", "suite", "layer"];

/** @hime5 msch.oracle-rules.no-disabled-oracle.disabled-modifiers */
const DISABLED_MODIFIERS: readonly string[] = ["skip", "only", "todo", "fails", "skipIf", "runIf"];

/** @hime5 msch.oracle-rules.no-disabled-oracle.trial-keys */
const TRIAL_KEYS: readonly string[] = ["numRuns", "runs", "trials", "count"];

/** @hime5 msch.oracle-rules.no-disabled-oracle.histories-key */
const HISTORIES_KEY = "histories";

/** @hime5 msch.oracle-rules.no-disabled-oracle.enumerated-key */
const ENUMERATED_KEY = "enumerated";

/** @hime5 msch.oracle-rules.no-disabled-oracle.random-params-name */
const RANDOM_PARAMS_NAME = "oracleRandomParameters";

/** @hime5 msch.oracle-rules.no-disabled-oracle.messages */
const MESSAGES = {
  disabledModifier:
    "Disabled or focused test modifiers (.skip, .only, .todo, .fails, .skipIf, .runIf) are forbidden. Remove the modifier so every test and oracle runs unconditionally (use oracleReplayTest for replay selection).",
  conditionalOrLoop:
    "Registering tests or oracles inside conditionals or loops is forbidden because coverage can silently drop to zero. Register oracleProperty / test unconditionally at top level (or use test.each / enumerated histories).",
  lowTrials:
    "Non-enumerated oracle generators must run at least 100 trials. Raise the trial count to at least 100 or omit it to use the default.",
} as const;

const isControlFlowNode = (node: ESTree.Node): boolean =>
  node.type === "IfStatement" ||
  node.type === "ConditionalExpression" ||
  node.type === "SwitchStatement" ||
  node.type === "LogicalExpression" ||
  node.type === "ForStatement" ||
  node.type === "ForInStatement" ||
  node.type === "ForOfStatement" ||
  node.type === "WhileStatement" ||
  node.type === "DoWhileStatement";

const isFunctionBoundary = (node: ESTree.Node): boolean =>
  node.type === "FunctionDeclaration" ||
  node.type === "FunctionExpression" ||
  node.type === "ArrowFunctionExpression";

const suiteCallParentOf = (fn: ESTree.Node): Option.Option<ESTree.Node> => {
  const { parent } = fn;
  if (Predicate.isNullish(parent) || parent.type !== "CallExpression") {
    return Option.none();
  }
  const root = Arr.head(calleeChainOf(parent.callee));
  if (Option.exists(root, (name) => Arr.contains(SUITE_ROOTS, name))) {
    return Option.fromNullishOr(parent.parent);
  }
  return Option.none();
};

const nextAncestorOf = (target: ESTree.Node): Option.Option<ESTree.Node> => {
  if (isFunctionBoundary(target)) {
    return suiteCallParentOf(target);
  }
  return Option.fromNullishOr(target.parent);
};

const isInsideControlFlow = (node: ESTree.Node): boolean => {
  let current = Option.fromNullishOr(node.parent);
  while (Option.isSome(current)) {
    const target = current.value;
    if (isControlFlowNode(target)) {
      return true;
    }
    current = nextAncestorOf(target);
  }
  return false;
};

const lowTrialsAt = (
  counted: ESTree.Node,
  node: ESTree.Node,
  constNumbers: ReadonlyMap<string, number>,
): readonly Finding[] =>
  pipe(
    staticNumberOf(counted, constNumbers),
    Option.filter((count) => count < MIN_TRIALS),
    Option.map(() => ({ node, message: MESSAGES.lowTrials })),
    Option.toArray,
  );

const lowTrialPropsIn =
  (constNumbers: ReadonlyMap<string, number>) =>
  (obj: ESTree.ObjectExpression): readonly Finding[] => {
    if (Option.isSome(objectPropertyOf(obj, ENUMERATED_KEY))) {
      return [];
    }
    return pipe(
      TRIAL_KEYS,
      Arr.flatMap((key) => Option.toArray(objectPropertyOf(obj, key))),
      Arr.flatMap((prop) => lowTrialsAt(prop.value, prop, constNumbers)),
    );
  };

const lowTrialsIn = (
  node: ESTree.CallExpression,
  constNumbers: ReadonlyMap<string, number>,
): readonly Finding[] => {
  const options = oracleOptionsObjectOf(node);
  const histories = pipe(
    options,
    Option.flatMap((found) => objectPropertyOf(found, HISTORIES_KEY)),
    Option.map((prop) => unwrapExpression(prop.value)),
    Option.filter((value) => value.type === "ObjectExpression"),
  );
  return pipe(Arr.getSomes([options, histories]), Arr.flatMap(lowTrialPropsIn(constNumbers)));
};

const lowRandomTrialsIn = (
  node: ESTree.CallExpression,
  constNumbers: ReadonlyMap<string, number>,
): readonly Finding[] => {
  const callee = unwrapExpression(node.callee);
  if (callee.type !== "Identifier" || callee.name !== RANDOM_PARAMS_NAME) {
    return [];
  }
  return pipe(
    Option.toArray(Arr.head(node.arguments)),
    Arr.flatMap((count) => lowTrialsAt(count, count, constNumbers)),
  );
};

const disabledIn = (node: ESTree.CallExpression, chain: readonly string[]): readonly Finding[] => {
  if (Arr.isReadonlyArrayEmpty(Arr.intersection(chain, DISABLED_MODIFIERS))) {
    return [];
  }
  return [{ node, message: MESSAGES.disabledModifier }];
};

const conditionalIn = (node: ESTree.CallExpression): readonly Finding[] => {
  if (!isInsideControlFlow(node)) {
    return [];
  }
  return [{ node, message: MESSAGES.conditionalOrLoop }];
};

const registrationProblemsIn = (node: ESTree.CallExpression): readonly Finding[] => {
  const chain = calleeChainOf(node.callee);
  if (!Option.exists(Arr.head(chain), (name) => Arr.contains(REGISTRATION_ROOTS, name))) {
    return [];
  }
  return [...disabledIn(node, chain), ...conditionalIn(node)];
};

const trialProblemsIn = (
  node: ESTree.CallExpression,
  constNumbers: ReadonlyMap<string, number>,
): readonly Finding[] => {
  if (isOraclePropertyCall(node)) {
    return lowTrialsIn(node, constNumbers);
  }
  return lowRandomTrialsIn(node, constNumbers);
};

const problemsIn = (
  node: ESTree.CallExpression,
  constNumbers: ReadonlyMap<string, number>,
): readonly Finding[] => {
  const { parent } = node;
  if (
    Predicate.isNotNullish(parent) &&
    parent.type === "CallExpression" &&
    parent.callee === node
  ) {
    return [];
  }
  return [...registrationProblemsIn(node), ...trialProblemsIn(node, constNumbers)];
};

/** @hime5 msch.oracle-rules.no-disabled-oracle.rule */
export const noDisabledOracle: Rule = {
  meta: { type: "problem" },
  create: (context) => {
    let constNumbers: ReadonlyMap<string, number> = new Map();
    return {
      Program: (program): void => {
        constNumbers = collectConstNumbers(program);
      },
      CallExpression: (node): void => {
        for (const found of problemsIn(node, constNumbers)) {
          context.report({ ...found });
        }
      },
    };
  },
};
