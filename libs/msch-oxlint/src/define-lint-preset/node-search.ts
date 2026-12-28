import { childNodesOf, nodesHeldBy } from "@r_masseater/msch-workspace/read-estree";
import { Predicate } from "effect";
import type { ESTree } from "vite-plus/lint/plugins";

export const someNodeIn = (root: object, matches: (node: ESTree.Node) => boolean): boolean => {
  const stack: ESTree.Node[] = [...nodesHeldBy(root)];
  for (let node = stack.pop(); Predicate.isNotUndefined(node); node = stack.pop()) {
    if (matches(node)) {
      return true;
    }
    stack.push(...childNodesOf(node));
  }
  return false;
};
