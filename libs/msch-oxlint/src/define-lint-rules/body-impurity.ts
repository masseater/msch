import { Array as Arr, Option, pipe } from "effect";
import type { ESTree } from "vite-plus/lint/plugins";

import { isGlobalObject, readsEnvironment } from "./environment-reads.ts";
import { isEffectRun } from "./recovery-call.ts";
import { rootOf, writtenBy } from "./state-writes.ts";
import type { ParserServices } from "./typed-rule.ts";
import type { References } from "./variable-references.ts";

/** @hime5 msch.body-impurity.kind */
export type Impurity =
  | "environment"
  | "moduleState"
  | "noValue"
  | "nullable"
  | "promise"
  | "runsEffect"
  | "throws"
  | "unknownGuard";

/** @hime5 msch.body-impurity.finding */
export interface Finding {
  readonly kind: Impurity;
  readonly node: ESTree.Node;
}

export const bodyFindings = (
  services: ParserServices,
  references: References,
  nodes: readonly ESTree.Node[],
): readonly Finding[] => {
  const first = (kind: Impurity, holds: (found: ESTree.Node) => boolean): Option.Option<Finding> =>
    pipe(
      nodes,
      Arr.findFirst(holds),
      Option.map((found) => ({ kind, node: found })),
    );
  const written = writtenBy(services);
  const writesTo =
    (holds: (root: ESTree.Node) => boolean) =>
    (found: ESTree.Node): boolean =>
      pipe(
        written(found),
        Arr.some((target) => holds(rootOf(target))),
      );
  const isEnvironment = readsEnvironment(references);
  const isGlobal = isGlobalObject(references);
  return Arr.getSomes([
    first("throws", ({ type }) => type === "ThrowStatement" || type === "TryStatement"),
    first("environment", (found) => isEnvironment(found) || writesTo(isGlobal)(found)),
    first("moduleState", writesTo(references.isOfModule)),
    first("runsEffect", isEffectRun),
  ]);
};
