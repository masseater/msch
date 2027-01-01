import { Option, pipe } from "effect";
import type { Context } from "vite-plus/lint/plugins";

import { bodyFindings } from "./body-impurity.ts";
import type { Finding } from "./body-impurity.ts";
import { isFunctionExpression } from "./body-nodes.ts";
import type { NamedFunction } from "./body-nodes.ts";
import { returnedType } from "./effect-types.ts";
import { isEffectful } from "./effectful-type.ts";
import { isTypedOutside } from "./type-owner.ts";
import type { ParserServices } from "./typed-rule.ts";
import { guardsUnknown, valueFinding } from "./value-impurity.ts";
import type { References } from "./variable-references.ts";

const isOwnPlain = (services: ParserServices, { node }: NamedFunction): boolean =>
  !(isFunctionExpression(node) && isTypedOutside(services)(node)) &&
  !pipe(
    returnedType(services.getTypeAtLocation(node).native),
    Option.exists(isEffectful(services.program.native.checker)),
  );

export const impuritiesOf =
  (context: Context, services: ParserServices, references: References) =>
  (found: NamedFunction): readonly Finding[] => {
    if (!isOwnPlain(services, found)) {
      return [];
    }
    const { node } = found;
    return [
      ...bodyFindings(services, references, found),
      ...pipe(
        valueFinding(context, services, found),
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
