import { FOUNDATION_PACKAGE } from "@r_masseater/msch-vocabulary";
import { unwrapExpression } from "@r_masseater/msch-workspace/read-estree";
import { Array as Arr, Option, pipe } from "effect";
import type { ESTree, Rule } from "vite-plus/lint/plugins";

import {
  calleeChainOf,
  isOraclePropertyCall,
  objectPropertyOf,
  oracleOptionsObjectOf,
} from "./ast-walk.ts";
import { collectConstNumbers, staticNumberOf } from "./static-values.ts";

/** @hime5 msch.oracle-rules.replayable-seed.seed-key */
const SEED_KEY = "seed";

/** @hime5 msch.oracle-rules.replayable-seed.histories-key */
const HISTORIES_KEY = "histories";

/** @hime5 msch.oracle-rules.replayable-seed.random-params-name */
const RANDOM_PARAMS_NAME = "oracleRandomParameters";

/** @hime5 msch.oracle-rules.replayable-seed.single-segment */
const SINGLE_SEGMENT = 1;

/** @hime5 msch.oracle-rules.replayable-seed.member-name */
const MEMBER_NAME = 1;

/** @hime5 msch.oracle-rules.replayable-seed.options-argument */
const OPTIONS_ARGUMENT = 1;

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
          item.source.value !== FOUNDATION_PACKAGE.fastCheck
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

const fixedSeedIn =
  (constNumbers: ReadonlyMap<string, number>) =>
  (obj: ESTree.ObjectExpression): Option.Option<ESTree.Node> =>
    pipe(
      objectPropertyOf(obj, SEED_KEY),
      Option.filter(({ value }) => Option.isSome(staticNumberOf(value, constNumbers))),
    );

const objectIn = (node: ESTree.Node): Option.Option<ESTree.ObjectExpression> =>
  Option.liftPredicate(unwrapExpression(node), (value) => value.type === "ObjectExpression");

const oracleSeedsIn = (
  node: ESTree.CallExpression,
  constNumbers: ReadonlyMap<string, number>,
): readonly ESTree.Node[] => {
  const options = oracleOptionsObjectOf(node);
  const histories = pipe(
    options,
    Option.flatMap((found) => objectPropertyOf(found, HISTORIES_KEY)),
    Option.flatMap(({ value }) => objectIn(value)),
  );
  return pipe(
    Arr.getSomes([options, histories]),
    Arr.flatMap((obj) => Option.toArray(fixedSeedIn(constNumbers)(obj))),
  );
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
  const second = Arr.get(chain, MEMBER_NAME);
  return (
    Option.contains(root, FC_ROOT) &&
    Option.exists(second, (method) => Arr.contains(FC_METHODS, method))
  );
};

/** @hime5 msch.oracle-rules.replayable-seed.seed-context */
interface SeedContext {
  readonly fcAssertBindings: ReadonlySet<string>;
  readonly constNumbers: ReadonlyMap<string, number>;
}

const isRandomParamsCall = (node: ESTree.CallExpression): boolean => {
  const callee = unwrapExpression(node.callee);
  return callee.type === "Identifier" && callee.name === RANDOM_PARAMS_NAME;
};

const seedsIn = (node: ESTree.CallExpression, context: SeedContext): readonly ESTree.Node[] => {
  const { fcAssertBindings, constNumbers } = context;
  if (isOraclePropertyCall(node)) {
    return oracleSeedsIn(node, constNumbers);
  }
  const second = Arr.get(node.arguments, OPTIONS_ARGUMENT);
  if (isRandomParamsCall(node)) {
    return pipe(
      second,
      Option.filter((seed) => Option.isSome(staticNumberOf(seed, constNumbers))),
      Option.toArray,
    );
  }
  if (!isFcAssertCall(calleeChainOf(node.callee), fcAssertBindings)) {
    return [];
  }
  return pipe(
    second,
    Option.flatMap(objectIn),
    Option.flatMap(fixedSeedIn(constNumbers)),
    Option.toArray,
  );
};

/** @hime5 msch.oracle-rules.replayable-seed.rule */
export const replayableSeed: Rule = {
  meta: { type: "problem" },
  create: (context) => {
    let fcAssertBindings: ReadonlySet<string> = new Set();
    let constNumbers: ReadonlyMap<string, number> = new Map();
    return {
      Program: (program): void => {
        fcAssertBindings = collectFcAssertBindings(program);
        constNumbers = collectConstNumbers(program);
      },
      CallExpression: (node): void => {
        for (const seed of seedsIn(node, { fcAssertBindings, constNumbers })) {
          context.report({ node: seed, message: MESSAGE });
        }
      },
    };
  },
};
