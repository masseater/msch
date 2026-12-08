import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Option, String as Str } from "effect";

import { agentDocProblems } from "#/shared/lib/agent-docs.ts";
import { positionOf } from "#/shared/lib/text-position.ts";

/**
 * Rule reported when an agent document still carries the generated Vite+ guidance block.
 * @hime5 msch.vite-plus-block.rule
 */
const RULE: RuleName = "vite-plus-block";

/**
 * Comment that opens the block Vite+ writes into agent documents, assembled from parts so this file
 * does not contain it.
 * @hime5 msch.vite-plus-block.marker
 */
const MARKER = Arr.join(["<!--", "VITE PLUS START", "-->"], "");

/**
 * Explains that Vite+ rewrites the block on every config run and tells the author to delete it,
 * since the skill already reads the same guidance.
 * @hime5 msch.vite-plus-block.message
 */
const MESSAGE =
  "holds the Vite+ block that `vp create --agent` and `vp migrate --agent` write, and every `vp config` rewrites it. Delete the block with its markers. The vite-plus skill reads the same guidance from node_modules/vite-plus/AGENTS.md.";

/**
 * Finds the opening marker in one agent document and reports its position, or nothing when the
 * document has no block.
 */
const problemIn =
  (file: string) =>
  (source: string): Option.Option<Problem> => {
    const index = Str.indexOf(MARKER)(source);
    if (Option.isNone(index)) {
      return Option.none();
    }
    return Option.some({ file, ...positionOf(source)(index.value), rule: RULE, message: MESSAGE });
  };

/**
 * Reports every agent document under a repository that still holds the generated Vite+ block.
 * @internal
 */
export const checkVitePlusBlock = (root: string): ReturnType<typeof agentDocProblems> =>
  agentDocProblems(root, problemIn);
