import { Array as Arr, Option, pipe } from "effect";
import type { ESTree, Rule } from "vite-plus/lint/plugins";

import {
  calleeChainOf,
  isOraclePropertyCall,
  objectPropertyOf,
  oracleOptionsObjectOf,
  staticNumberOf,
  unwrapExpression,
} from "./ast-walk.ts";

/** @hime5 msch.oracle-rules.replayable-seed.seed-key */
const SEED_KEY = "seed";

/** @hime5 msch.oracle-rules.replayable-seed.histories-key */
const HISTORIES_KEY = "histories";

/** @hime5 msch.oracle-rules.replayable-seed.random-params-name */
const RANDOM_PARAMS_NAME = "oracleRandomParameters";

/** @hime5 msch.oracle-rules.replayable-seed.single-segment */
const SINGLE_SEGMENT = 1;

/** @hime5 msch.oracle-rules.replayable-seed.second-index */
const SECOND = 1;

/** @hime5 msch.oracle-rules.replayable-seed.fc-package */
const FC_PACKAGE = "fast-check";

/** @hime5 msch.oracle-rules.replayable-seed.fc-root */
const FC_ROOT = "fc";

/** @hime5 msch.oracle-rules.replayable-seed.fc-methods */
const FC_METHODS: readonly string[] = ["assert", "check"];

/** @hime5 msch.oracle-rules.replayable-seed.message */
const MESSAGE =
  "Hardcoded numeric seed literals defeat environment-variable replay selection. Remove the fixed seed override so ORACLE_SEED / replay configuration controls random campaigns.";

const importedFcName = (specifier: ESTree.ImportSpecifier): string => {
  if (specifier.imported.type === "Identifier") {
    return specifier.imported.name;
  }
  return specifier.imported.value;
};

const collectFcAssertBindings = (program: ESTree.Program): ReadonlySet<string> =>
  new Set(
    pipe(
      program.body,
      Arr.flatMap((item): readonly string[] => {
        if (
          item.type !== "ImportDeclaration" ||
          item.importKind === "type" ||
          item.source.value !== FC_PACKAGE
        ) {
          return [];
        }
        return pipe(
          item.specifiers,
          Arr.flatMap((specifier): readonly string[] => {
            if (
              specifier.type === "ImportSpecifier" &&
              specifier.importKind !== "type" &&
              Arr.contains(FC_METHODS, importedFcName(specifier))
            ) {
              return [specifier.local.name];
            }
            return [];
          }),
        );
      }),
    ),
  );

const checkObjectForFixedSeed = (
  obj: ESTree.ObjectExpression,
  report: (node: ESTree.Node) => void,
): void => {
  const seedProp = objectPropertyOf(obj, SEED_KEY);
  if (Option.isSome(seedProp) && Option.isSome(staticNumberOf(seedProp.value.value))) {
    report(seedProp.value);
  }
};

const checkOraclePropertySeed = (
  node: ESTree.CallExpression,
  report: (node: ESTree.Node) => void,
): void => {
  const options = oracleOptionsObjectOf(node);
  if (Option.isNone(options)) {
    return;
  }
  checkObjectForFixedSeed(options.value, report);
  const histories = objectPropertyOf(options.value, HISTORIES_KEY);
  if (Option.isSome(histories)) {
    const historiesValue = unwrapExpression(histories.value.value);
    if (historiesValue.type === "ObjectExpression") {
      checkObjectForFixedSeed(historiesValue, report);
    }
  }
};

const isFcAssertCall = (
  chain: readonly string[],
  fcAssertBindings: ReadonlySet<string>,
): boolean => {
  const root = Arr.head(chain);
  if (
    chain.length === SINGLE_SEGMENT &&
    Option.exists(root, (name) => fcAssertBindings.has(name))
  ) {
    return true;
  }
  const second = Arr.get(chain, SECOND);
  return (
    Option.contains(root, FC_ROOT) &&
    Option.exists(second, (method) => Arr.contains(FC_METHODS, method))
  );
};

const checkFcSeed = (
  node: ESTree.CallExpression,
  fcAssertBindings: ReadonlySet<string>,
  report: (node: ESTree.Node) => void,
): void => {
  if (!isFcAssertCall(calleeChainOf(node.callee), fcAssertBindings)) {
    return;
  }
  const paramsArg = Arr.get(node.arguments, SECOND);
  if (Option.isSome(paramsArg)) {
    const paramsObj = unwrapExpression(paramsArg.value);
    if (paramsObj.type === "ObjectExpression") {
      checkObjectForFixedSeed(paramsObj, report);
    }
  }
};

const checkRandomParamsSeed = (
  node: ESTree.CallExpression,
  report: (node: ESTree.Node) => void,
): boolean => {
  const callee = unwrapExpression(node.callee);
  if (callee.type !== "Identifier" || callee.name !== RANDOM_PARAMS_NAME) {
    return false;
  }
  const replayArg = Arr.get(node.arguments, SECOND);
  if (Option.isSome(replayArg) && Option.isSome(staticNumberOf(replayArg.value))) {
    report(replayArg.value);
  }
  return true;
};

/** @hime5 msch.oracle-rules.replayable-seed.rule */
export const replayableSeed: Rule = {
  meta: { type: "problem" },
  create: (context) => {
    let fcAssertBindings: ReadonlySet<string> = new Set();
    const report = (node: ESTree.Node): void => {
      context.report({ node, message: MESSAGE });
    };

    return {
      Program: (program): void => {
        fcAssertBindings = collectFcAssertBindings(program);
      },
      CallExpression: (node): void => {
        if (isOraclePropertyCall(node)) {
          checkOraclePropertySeed(node, report);
          return;
        }
        if (checkRandomParamsSeed(node, report)) {
          return;
        }
        checkFcSeed(node, fcAssertBindings, report);
      },
    };
  },
};
