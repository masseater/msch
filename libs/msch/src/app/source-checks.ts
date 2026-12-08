import { checkRepository } from "@r_masseater/hime5";

import { namespaceDestructuringIn } from "#/features/source-code/find-namespace-destructuring/index.ts";
import { passThroughWrappersIn } from "#/features/source-code/find-pass-through-wrappers/index.ts";

/**
 * Runs hime5 over the repository with the msch source finders for pass-through wrappers and
 * namespace destructuring.
 * @internal
 */
export const checkSources = (root: string): ReturnType<typeof checkRepository> =>
  checkRepository(root, [passThroughWrappersIn, namespaceDestructuringIn]);
