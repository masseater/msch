import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { Match } from "effect";

import { SUPPRESSION, SUPPRESSION_MESSAGE } from "#/shared/lib/comment-directives.ts";
import { problemAtIndex } from "#/shared/lib/text-position.ts";

import type { FoundComment } from "./found-comment.ts";

/** @hime5 msch.comments.rule */
const RULE: RuleName = "comment";

/** @hime5 msch.comments.suppression-rule */
const SUPPRESSION_RULE: RuleName = "suppression";

/** @hime5 msch.comments.start */
const START = 0;

/** @hime5 msch.comments.message */
const MESSAGE =
  "Comments are not written in this repository. Say it with names and types in the code, put the reason in the commit message, and delete the comment.";

export const isSuppression = (comment: FoundComment): boolean => SUPPRESSION.test(comment.text);

export const problemOf =
  (file: string, source: string) =>
  (comment: FoundComment): Problem =>
    Match.value(isSuppression(comment)).pipe(
      Match.when(true, () =>
        problemAtIndex(SUPPRESSION_RULE)(file, source)(comment.index, SUPPRESSION_MESSAGE),
      ),
      Match.orElse(() => problemAtIndex(RULE)(file, source)(comment.index, MESSAGE)),
    );

export const unreadableProblem =
  (file: string, source: string) =>
  (message: string): Problem =>
    problemAtIndex(RULE)(file, source)(
      START,
      `msch could not read the comments in this file: ${message}`,
    );
