import { withSharedListings } from "@r_masseater/repo-kit/shared-listings";

import { checkTree } from "./tree-checks.ts";
import { withWorkTreeFiles } from "./work-tree-files.ts";

/** @internal */
export const checkWorkTree = (root: string): ReturnType<typeof checkTree> =>
  withWorkTreeFiles(root, withSharedListings(checkTree(root)));
