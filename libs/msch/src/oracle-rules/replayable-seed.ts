import { Array as Arr, Option, pipe } from "effect";
import type { ESTree, Rule } from "vite-plus/lint/plugins";

import {
  calleeChainOf,
  isOraclePropertyCall,
  objectPropertyOf,
  oracleOptionsObjectOf,
} from "./ast-walk.ts";
import { collectConstNumbers, staticNumberOf, unwrapExpression } from "./static-values.ts";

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
  constNumbers: ReadonlyMap<string, number>,
  report: (node: ESTree.Node) => void,
): void => {
  const seedProp = objectPropertyOf(obj, SEED_KEY);
  if (
    Option.isSome(seedProp) &&
    Option.isSome(staticNumberOf(seedProp.value.value, constNumbers))
  ) {
    report(seedProp.value);
  }
};

const checkOraclePropertySeed = (
  node: ESTree.CallExpression,
  constNumbers: ReadonlyMap<string, number>,
  report: (node: ESTree.Node) => void,
): void => {
  const options = oracleOptionsObjectOf(node);
  if (Option.isNone(options)) {
    return;
  }
  checkObjectForFixedSeed(options.value, constNumbers, report);
  const histories = objectPropertyOf(options.value, HISTORIES_KEY);
  if (Option.isSome(histories)) {
    const historiesValue = unwrapExpression(histories.value.value);
    if (historiesValue.type === "ObjectExpression") {
      checkObjectForFixedSeed(historiesValue, constNumbers, report);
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

/** @hime5 msch.oracle-rules.replayable-seed.seed-context */
interface SeedContext {
  readonly fcAssertBindings: ReadonlySet<string>;
  readonly constNumbers: ReadonlyMap<string, number>;
  readonly report: (node: ESTree.Node) => void;
}

const checkFcSeed = (node: ESTree.CallExpression, ctx: SeedContext): void => {
  if (!isFcAssertCall(calleeChainOf(node.callee), ctx.fcAssertBindings)) {
    return;
  }
  const paramsArg = Arr.get(node.arguments, SECOND);
  if (Option.isSome(paramsArg)) {
    const paramsObj = unwrapExpression(paramsArg.value);
    if (paramsObj.type === "ObjectExpression") {
      checkObjectForFixedSeed(paramsObj, ctx.constNumbers, ctx.report);
    }
  }
};

const checkRandomParamsSeed = (
  node: ESTree.CallExpression,
  constNumbers: ReadonlyMap<string, number>,
  report: (node: ESTree.Node) => void,
): boolean => {
  const callee = unwrapExpression(node.callee);
  if (callee.type !== "Identifier" || callee.name !== RANDOM_PARAMS_NAME) {
    return false;
  }
  const replayArg = Arr.get(node.arguments, SECOND);
  if (Option.isSome(replayArg) && Option.isSome(staticNumberOf(replayArg.value, constNumbers))) {
    report(replayArg.value);
  }
  return true;
};

/** @hime5 msch.oracle-rules.replayable-seed.rule */
export const replayableSeed: Rule = {
  meta: { type: "problem" },
  create: (context) => {
    let fcAssertBindings: ReadonlySet<string> = new Set();
    let constNumbers: ReadonlyMap<string, number> = new Map();
    const report = (node: ESTree.Node): void => {
      context.report({ node, message: MESSAGE });
    };

    return {
      Program: (program): void => {
        fcAssertBindings = collectFcAssertBindings(program);
        constNumbers = collectConstNumbers(program);
      },
      CallExpression: (node): void => {
        if (isOraclePropertyCall(node)) {
          checkOraclePropertySeed(node, constNumbers, report);
          return;
        }
        if (checkRandomParamsSeed(node, constNumbers, report)) {
          return;
        }
        checkFcSeed(node, { fcAssertBindings, constNumbers, report });
      },
    };
  },
};
