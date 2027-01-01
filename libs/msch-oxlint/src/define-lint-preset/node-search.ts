import { childNodesOf, nodesHeldBy } from "@r_masseater/msch-workspace/read-estree";
import { Array as Arr, Option, Predicate, pipe } from "effect";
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

export const nodesIn = (root: object): readonly ESTree.Node[] => {
  const found: ESTree.Node[] = [];
  someNodeIn(root, (node) => {
    found.push(node);
    return false;
  });
  return found;
};

const outermost = (node: ESTree.Node): ESTree.Node =>
  pipe(Option.fromNullishOr(node.parent), Option.match({ onNone: () => node, onSome: outermost }));

export const nodesAround = (root: object): readonly ESTree.Node[] =>
  pipe(
    nodesHeldBy(root),
    Arr.flatMap((node) => nodesIn(outermost(node))),
  );
