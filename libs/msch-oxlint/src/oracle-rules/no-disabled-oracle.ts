import { Array as Arr, Option, Predicate, pipe } from "effect";
import type { ESTree, Rule } from "vite-plus/lint/plugins";

import {
  calleeChainOf,
  isOraclePropertyCall,
  objectPropertyOf,
  oracleOptionsObjectOf,
} from "./ast-walk.ts";
import { collectConstNumbers, staticNumberOf, unwrapExpression } from "./static-values.ts";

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

const checkTrialCountProps = (
  obj: ESTree.ObjectExpression,
  constNumbers: ReadonlyMap<string, number>,
  report: (node: ESTree.Node, message: string) => void,
): void => {
  if (Option.isSome(objectPropertyOf(obj, ENUMERATED_KEY))) {
    return;
  }
  for (const key of TRIAL_KEYS) {
    const prop = objectPropertyOf(obj, key);
    if (Option.isSome(prop)) {
      const count = staticNumberOf(prop.value.value, constNumbers);
      if (Option.isSome(count) && count.value < MIN_TRIALS) {
        report(prop.value, MESSAGES.lowTrials);
      }
    }
  }
};

const checkOracleTrials = (
  node: ESTree.CallExpression,
  constNumbers: ReadonlyMap<string, number>,
  report: (node: ESTree.Node, message: string) => void,
): void => {
  const options = oracleOptionsObjectOf(node);
  if (Option.isNone(options)) {
    return;
  }
  checkTrialCountProps(options.value, constNumbers, report);
  const histories = objectPropertyOf(options.value, HISTORIES_KEY);
  if (Option.isSome(histories)) {
    const value = unwrapExpression(histories.value.value);
    if (value.type === "ObjectExpression") {
      checkTrialCountProps(value, constNumbers, report);
    }
  }
};

const checkRandomParamsCall = (
  node: ESTree.CallExpression,
  constNumbers: ReadonlyMap<string, number>,
  report: (node: ESTree.Node, message: string) => void,
): void => {
  const callee = unwrapExpression(node.callee);
  if (callee.type !== "Identifier" || callee.name !== RANDOM_PARAMS_NAME) {
    return;
  }
  const firstArg = Arr.head(node.arguments);
  if (Option.isSome(firstArg)) {
    const count = staticNumberOf(firstArg.value, constNumbers);
    if (Option.isSome(count) && count.value < MIN_TRIALS) {
      report(firstArg.value, MESSAGES.lowTrials);
    }
  }
};

const checkRegistration = (
  node: ESTree.CallExpression,
  report: (node: ESTree.Node, message: string) => void,
): void => {
  const chain = calleeChainOf(node.callee);
  const root = Arr.head(chain);
  if (!Option.exists(root, (name) => Arr.contains(REGISTRATION_ROOTS, name))) {
    return;
  }
  const hasDisabled = pipe(
    chain,
    Arr.some((segment) => Arr.contains(DISABLED_MODIFIERS, segment)),
  );
  if (hasDisabled) {
    report(node, MESSAGES.disabledModifier);
  }
  if (isInsideControlFlow(node)) {
    report(node, MESSAGES.conditionalOrLoop);
  }
};

const handleCall = (
  node: ESTree.CallExpression,
  constNumbers: ReadonlyMap<string, number>,
  report: (node: ESTree.Node, message: string) => void,
): void => {
  const { parent } = node;
  if (
    Predicate.isNotNullish(parent) &&
    parent.type === "CallExpression" &&
    parent.callee === node
  ) {
    return;
  }
  checkRegistration(node, report);
  if (isOraclePropertyCall(node)) {
    checkOracleTrials(node, constNumbers, report);
    return;
  }
  checkRandomParamsCall(node, constNumbers, report);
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
        handleCall(node, constNumbers, (target, message) => {
          context.report({ node: target, message });
        });
      },
    };
  },
};
