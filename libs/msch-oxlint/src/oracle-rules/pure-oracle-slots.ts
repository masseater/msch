import { stripLeadingGlobalThis } from "@r_masseater/msch-workspace/concrete-boundaries";
import { Array as Arr, Option, pipe } from "effect";
import type { ESTree, Rule } from "vite-plus/lint/plugins";

import { collectNonDriverSlots, firstAtEachNode, memberChainOf } from "./ast-walk.ts";
import type { Finding } from "./ast-walk.ts";
import {
  NOTHING_FOUND,
  collectFileDeclarations,
  foundReachableFrom,
  isReferenceIdentifier,
} from "./file-graph.ts";
import type { Visited } from "./file-graph.ts";
import { optionsRuleOf } from "./options-rule.ts";

/** @hime5 msch.oracle-rules.pure-oracle-slots.start */
const START = 0;

/** @hime5 msch.oracle-rules.pure-oracle-slots.vacant */
const VACANT = 0;

/** @hime5 msch.oracle-rules.pure-oracle-slots.step */
const STEP = 1;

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

const matchesPrefix = (chain: readonly string[], prefix: readonly string[]): boolean => {
  if (chain.length < prefix.length) {
    return false;
  }
  for (let index = START; index < prefix.length; index += STEP) {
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
  const chain = stripLeadingGlobalThis(rawChain);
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
  node.arguments.length === VACANT &&
  node.callee.type === "Identifier" &&
  node.callee.name === DATE_NAME &&
  !shadowed.has(DATE_NAME);

const isBannedIdentifier = (node: ESTree.Node, shadowed: ReadonlySet<string>): boolean =>
  node.type === "Identifier" &&
  isReferenceIdentifier(node) &&
  !shadowed.has(node.name) &&
  Arr.contains(BANNED_TIMER_AND_FETCH, node.name);

const impureAt = (node: ESTree.Node, shadowed: ReadonlySet<string>): Visited<Finding> => {
  const found = Option.some({ node, message: MESSAGE });
  if (isZeroArgNewDate(node, shadowed)) {
    return { descend: true, found };
  }
  if (node.type === "MemberExpression" && isImpureMember(node, shadowed)) {
    return { descend: false, found };
  }
  if (isBannedIdentifier(node, shadowed)) {
    return { descend: true, found };
  }
  return NOTHING_FOUND;
};

/** @hime5 msch.oracle-rules.pure-oracle-slots.rule */
export const pureOracleSlots: Rule = optionsRuleOf((program) => {
  const declarations = collectFileDeclarations(program);
  return (options) =>
    pipe(
      collectNonDriverSlots(options, []),
      Arr.flatMap((slot) => foundReachableFrom(slot, declarations, impureAt)),
      firstAtEachNode,
    );
});
