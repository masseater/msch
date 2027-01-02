import { withWorkTreeFiles } from "@r_masseater/msch-workspace/work-tree-files";
import { withSharedListings } from "@r_masseater/repo-kit/shared-listings";

import { checkTree } from "./tree-checks.ts";

/** @internal */
export const checkWorkTree = (root: string): ReturnType<typeof checkTree> =>
  withWorkTreeFiles(root, withSharedListings(checkTree(root)));
