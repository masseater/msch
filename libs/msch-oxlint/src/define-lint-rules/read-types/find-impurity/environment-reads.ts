import { memberSegmentOf, unwrapExpression } from "@r_masseater/msch-workspace/read-estree";
import { Array as Arr, Option, pipe } from "effect";
import type { ESTree } from "vite-plus/lint/plugins";

import type { References } from "#/define-lint-rules/read-types/variable-references.ts";

/** @hime5 msch.environment-reads.environment */
const ENVIRONMENT: readonly string[] = [
  "document",
  "window",
  "navigator",
  "performance",
  "location",
];

/** @hime5 msch.environment-reads.global-object */
const GLOBAL_OBJECT = "globalThis";

const isGlobalNamed =
  ({ isGlobal }: References, names: readonly string[]) =>
  (node: ESTree.Node): boolean =>
    node.type === "Identifier" && Arr.contains(names, node.name) && isGlobal(node);

export const readsEnvironment =
  (references: References) =>
  (node: ESTree.Node): boolean => {
    if (node.type !== "MemberExpression") {
      return isGlobalNamed(references, ENVIRONMENT)(node);
    }
    return (
      isGlobalNamed(references, [GLOBAL_OBJECT])(unwrapExpression(node.object)) &&
      pipe(
        memberSegmentOf(node),
        Option.exists((name) => Arr.contains(ENVIRONMENT, name)),
      )
    );
  };

export const isGlobalObject = (references: References): ((node: ESTree.Node) => boolean) =>
  isGlobalNamed(references, [GLOBAL_OBJECT]);
