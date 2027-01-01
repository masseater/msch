import { Option, pipe } from "effect";
import type { Context } from "vite-plus/lint/plugins";

import { bodyFindings } from "./body-impurity.ts";
import type { Finding } from "./body-impurity.ts";
import type { NamedFunction } from "./body-nodes.ts";
import { drawingOnly } from "./drawing-effects.ts";
import { bodyNodes } from "./function-body.ts";
import { isOwnPlain } from "./own-plain.ts";
import type { ParserServices } from "./typed-rule.ts";
import { guardsUnknown, valueFinding } from "./value-impurity.ts";
import type { References } from "./variable-references.ts";

export const impuritiesOf = (
  context: Context,
  services: ParserServices,
  references: References,
) => {
  const isDrawingOnly = drawingOnly(services, references);
  return (found: NamedFunction): readonly Finding[] => {
    if (!isOwnPlain(services, found)) {
      return [];
    }
    const { node } = found;
    const nodes = bodyNodes(services, found.node);
    return [
      ...bodyFindings(services, references, nodes),
      ...pipe(
        valueFinding(context, services, found),
        Option.filter((kind) => kind !== "noValue" || !isDrawingOnly(nodes)),
        Option.map((kind): Finding => ({ kind, node })),
        Option.toArray,
      ),
      ...pipe(
        Option.some<Finding>({ kind: "unknownGuard", node }),
        Option.filter(() => guardsUnknown(services, found)),
        Option.toArray,
      ),
    ];
  };
};
