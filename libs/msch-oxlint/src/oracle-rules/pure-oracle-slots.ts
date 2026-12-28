import { Array as Arr, Option, pipe } from "effect";
import type { ESTree, Rule } from "vite-plus/lint/plugins";

import {
  collectNonDriverSlots,
  isOraclePropertyCall,
  memberChainOf,
  oracleOptionsObjectOf,
} from "./ast-walk.ts";
import { collectFileDeclarations, isReferenceIdentifier, walkReachableFrom } from "./file-graph.ts";
import type { FileDeclarations } from "./file-graph.ts";

/** @hime5 msch.oracle-rules.pure-oracle-slots.zero */
const ZERO = 0;

/** @hime5 msch.oracle-rules.pure-oracle-slots.one */
const ONE = 1;

/** @hime5 msch.oracle-rules.pure-oracle-slots.global-this */
const GLOBAL_THIS = "globalThis";

/** @hime5 msch.oracle-rules.pure-oracle-slots.date-name */
const DATE_NAME = "Date";

/** @hime5 msch.oracle-rules.pure-oracle-slots.banned-globals */
const BANNED_TIMER_AND_FETCH: readonly string[] = [
  "setTimeout",
  "setInterval",
  "setImmediate",
  "queueMicrotask",
  "fetch",
];

/** @hime5 msch.oracle-rules.pure-oracle-slots.banned-member-chains */
const BANNED_MEMBER_CHAINS: readonly (readonly string[])[] = [
  ["Date", "now"],
  ["Temporal", "Now"],
  ["performance", "now"],
  ["Math", "random"],
  ["crypto", "getRandomValues"],
  ["crypto", "randomUUID"],
  ["process", "env"],
];

/** @hime5 msch.oracle-rules.pure-oracle-slots.message */
const MESSAGE =
  "Oracle slots other than `driver` must be pure and deterministic: do not read clocks (Date.now, new Date(), Temporal.Now, performance.now), ambient randomness (Math.random, crypto.getRandomValues, crypto.randomUUID), timers, process.env, or fetch. Move ambient I/O into `driver` or supply deterministic values in the history.";

const stripGlobalThis = (chain: readonly string[]): readonly string[] => {
  const head = Arr.head(chain);
  if (Option.isSome(head) && head.value === GLOBAL_THIS) {
    return Arr.drop(chain, ONE);
  }
  return chain;
};

const matchesPrefix = (chain: readonly string[], prefix: readonly string[]): boolean => {
  if (chain.length < prefix.length) {
    return false;
  }
  for (let index = ZERO; index < prefix.length; index += ONE) {
    if (chain[index] !== prefix[index]) {
      return false;
    }
  }
  return true;
};

const isImpureMember = (node: ESTree.MemberExpression, shadowed: ReadonlySet<string>): boolean => {
  const rawChain = memberChainOf(node);
  const head = Arr.head(rawChain);
  if (Option.isNone(head) || shadowed.has(head.value)) {
    return false;
  }
  const chain = stripGlobalThis(rawChain);
  const strippedHead = Arr.head(chain);
  if (
    rawChain.length !== chain.length &&
    Option.exists(strippedHead, (name) => Arr.contains(BANNED_TIMER_AND_FETCH, name))
  ) {
    return true;
  }
  return pipe(
    BANNED_MEMBER_CHAINS,
    Arr.some((banned) => matchesPrefix(chain, banned)),
  );
};

const isZeroArgNewDate = (node: ESTree.Node, shadowed: ReadonlySet<string>): boolean =>
  node.type === "NewExpression" &&
  node.arguments.length === ZERO &&
  node.callee.type === "Identifier" &&
  node.callee.name === DATE_NAME &&
  !shadowed.has(DATE_NAME);

const isBannedIdentifier = (node: ESTree.Node, shadowed: ReadonlySet<string>): boolean =>
  node.type === "Identifier" &&
  isReferenceIdentifier(node) &&
  !shadowed.has(node.name) &&
  Arr.contains(BANNED_TIMER_AND_FETCH, node.name);

const inspectSlot = (
  slot: ESTree.Node,
  declarations: FileDeclarations,
  reportOnce: (target: ESTree.Node) => void,
): void => {
  walkReachableFrom(slot, declarations, (reachable, shadowed) => {
    if (isZeroArgNewDate(reachable, shadowed)) {
      reportOnce(reachable);
      return true;
    }
    if (reachable.type === "MemberExpression" && isImpureMember(reachable, shadowed)) {
      reportOnce(reachable);
      return false;
    }
    if (isBannedIdentifier(reachable, shadowed)) {
      reportOnce(reachable);
    }
    return true;
  });
};

/** @hime5 msch.oracle-rules.pure-oracle-slots.rule */
export const pureOracleSlots: Rule = {
  meta: { type: "problem" },
  create: (context) => {
    let declarations: FileDeclarations = new Map();

    return {
      Program: (program): void => {
        declarations = collectFileDeclarations(program);
      },
      CallExpression: (node): void => {
        if (!isOraclePropertyCall(node)) {
          return;
        }
        const options = oracleOptionsObjectOf(node);
        if (Option.isNone(options)) {
          return;
        }
        const reported = new Set<ESTree.Node>();
        const reportOnce = (target: ESTree.Node): void => {
          if (!reported.has(target)) {
            reported.add(target);
            context.report({ node: target, message: MESSAGE });
          }
        };
        for (const slot of collectNonDriverSlots(options.value, [])) {
          inspectSlot(slot, declarations, reportOnce);
        }
      },
    };
  },
};
