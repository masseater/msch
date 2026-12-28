import { namespaceDestructuringIn } from "#/find-namespace-destructuring/index.ts";
import { passThroughWrappersIn } from "#/find-pass-through-wrappers/index.ts";

/** @hime5 msch-checks.source-checks.registry */
export const SOURCE_CHECKS = [passThroughWrappersIn, namespaceDestructuringIn];
