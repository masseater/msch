import { Array as Arr, Option, pipe } from "effect";
import type { ESTree } from "vite-plus/lint/plugins";

import { isFunctionExpression, nodesIn } from "#/define-lint-rules/body-nodes.ts";
import type { FunctionNode } from "#/define-lint-rules/body-nodes.ts";
import { isTypedOutside } from "#/define-lint-rules/read-types/type-owner.ts";
import type { ParserServices } from "#/define-lint-rules/typed-rule.ts";

import { callTaking } from "./call-taking.ts";
import { givesEffect } from "./effectful-type.ts";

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

export const bodyNodes = (services: ParserServices, node: FunctionNode): readonly ESTree.Node[] => {
  const body = Option.toArray(Option.fromNullishOr(node.body));
  const seenNodes = nodesIn(hiddenIn(services));
  return pipe([...node.params, ...body], Arr.flatMap(seenNodes));
};
