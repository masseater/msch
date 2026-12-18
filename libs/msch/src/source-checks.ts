import type { SourceCheck } from "@r_masseater/repo-kit/project";

import { namespaceDestructuringIn } from "#/find-namespace-destructuring/index.ts";
import { passThroughWrappersIn } from "#/find-pass-through-wrappers/index.ts";

export const SOURCE_CHECKS: readonly SourceCheck[] = [
  passThroughWrappersIn,
  namespaceDestructuringIn,
];
