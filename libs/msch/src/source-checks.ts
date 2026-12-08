import { checkRepository } from "@r_masseater/hime5";

import { namespaceDestructuringIn } from "#/find-namespace-destructuring/index.ts";
import { passThroughWrappersIn } from "#/find-pass-through-wrappers/index.ts";

/** @internal */
export const checkSources = (root: string): ReturnType<typeof checkRepository> =>
  checkRepository(root, [passThroughWrappersIn, namespaceDestructuringIn]);
