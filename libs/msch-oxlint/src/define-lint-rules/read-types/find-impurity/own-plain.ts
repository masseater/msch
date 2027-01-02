import { Option, pipe } from "effect";

import { isFunctionExpression } from "#/define-lint-rules/body-nodes.ts";
import type { NamedFunction } from "#/define-lint-rules/body-nodes.ts";
import { returnedType } from "#/define-lint-rules/read-types/effect-types.ts";
import { isTypedOutside } from "#/define-lint-rules/read-types/type-owner.ts";
import type { ParserServices } from "#/define-lint-rules/typed-rule.ts";

import { isEffectful } from "./effectful-type.ts";

export const isOwnPlain = (services: ParserServices, { node }: NamedFunction): boolean =>
  !(isFunctionExpression(node) && isTypedOutside(services)(node)) &&
  !pipe(
    returnedType(services.getTypeAtLocation(node).native),
    Option.exists(isEffectful(services.program.native.checker)),
  );
