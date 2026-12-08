import { Array as Arr, Function as Fn, HashSet, pipe } from "effect";

/** A graph given as the nodes each node points to. */
export type Edges = Readonly<Record<string, readonly string[]>>;

/**
 * Argument count that marks a call of a dual function as data first.
 * @hime5 msch.reachable.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/** Walks a graph breadth first from a frontier, collecting the nodes seen. */
const visit = (
  edges: Edges,
  seen: HashSet.HashSet<string>,
  frontier: readonly string[],
): HashSet.HashSet<string> => {
  const fresh = HashSet.difference(HashSet.fromIterable(frontier), seen);
  if (HashSet.isEmpty(fresh)) {
    return seen;
  }
  const next = pipe(
    Arr.fromIterable(fresh),
    Arr.flatMap((id) => edges[id] ?? []),
  );
  return visit(edges, HashSet.union(seen, fresh), next);
};

/** Lists every node a graph reaches from the given roots. */
export const reachable: {
  (roots: readonly string[]): (edges: Edges) => readonly string[];
  (edges: Edges, roots: readonly string[]): readonly string[];
} = Fn.dual(DATA_FIRST_ARITY, (edges: Edges, roots: readonly string[]): readonly string[] =>
  Arr.fromIterable(visit(edges, HashSet.empty(), roots)),
);
