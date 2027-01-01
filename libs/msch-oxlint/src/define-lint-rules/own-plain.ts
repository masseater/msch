import { Option, pipe } from "effect";

import { isFunctionExpression } from "./body-nodes.ts";
import type { NamedFunction } from "./body-nodes.ts";
import { returnedType } from "./effect-types.ts";
import { isEffectful } from "./effectful-type.ts";
import { isTypedOutside } from "./type-owner.ts";
import type { ParserServices } from "./typed-rule.ts";

export const isOwnPlain = (services: ParserServices, { node }: NamedFunction): boolean =>
  !(isFunctionExpression(node) && isTypedOutside(services)(node)) &&
  !pipe(
    returnedType(services.getTypeAtLocation(node).native),
    Option.exists(isEffectful(services.program.native.checker)),
  );
