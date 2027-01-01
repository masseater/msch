import { Array as Arr, Option, pipe } from "effect";
import type { ESTree } from "vite-plus/lint/plugins";

import { callTaking, isFunctionExpression, nodesIn } from "./body-nodes.ts";
import type { NamedFunction } from "./body-nodes.ts";
import { givesEffect } from "./effectful-type.ts";
import { isGlobalObject, readsEnvironment } from "./environment-reads.ts";
import { isEffectRun } from "./recovery-call.ts";
import { rootOf, writtenBy } from "./state-writes.ts";
import { isTypedOutside } from "./type-owner.ts";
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

const hiddenIn =
  (services: ParserServices) =>
  (node: ESTree.Node): boolean => {
    if (!isFunctionExpression(node)) {
      return false;
    }
    return pipe(
      callTaking(node),
      Option.match({
        onNone: () => isTypedOutside(services)(node),
        onSome: (call) =>
          givesEffect(services.program.native.checker)(services.getTypeAtLocation(call).native),
      }),
    );
  };

export const bodyFindings = (
  services: ParserServices,
  references: References,
  { node }: NamedFunction,
): readonly Finding[] => {
  const body = Option.toArray(Option.fromNullishOr(node.body));
  const seenNodes = nodesIn(hiddenIn(services));
  const nodes = pipe([...node.params, ...body], Arr.flatMap(seenNodes));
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
