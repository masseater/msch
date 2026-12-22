import { namespaceDestructuringIn } from "#/find-namespace-destructuring/index.ts";
import { passThroughWrappersIn } from "#/find-pass-through-wrappers/index.ts";

/** @hime5 msch.source-checks.source-checks */
export const SOURCE_CHECKS = [passThroughWrappersIn, namespaceDestructuringIn];
