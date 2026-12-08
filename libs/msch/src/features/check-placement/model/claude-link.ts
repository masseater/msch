import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";

/**
 * Rule name under which CLAUDE.md files that are not links are reported.
 * @hime5 msch.claude-link.rule
 */
const RULE: RuleName = "claude-md-link";

/**
 * File name of Claude Code instructions that must point to AGENTS.md.
 * @hime5 msch.claude-link.claude-file
 */
const CLAUDE = "CLAUDE.md";

/**
 * File name the CLAUDE.md link must target.
 * @hime5 msch.claude-link.agents-file
 */
const AGENTS = "AGENTS.md";

/**
 * Line and column reported, since the problem concerns the whole file.
 * @hime5 msch.claude-link.first
 */
const FIRST = 1;

/**
 * How many links are read at once.
 * @hime5 msch.claude-link.read-concurrency
 */
const READ_CONCURRENCY = 16;

/**
 * Explanation shown for a CLAUDE.md that is a regular file or links elsewhere.
 * @hime5 msch.claude-link.message
 */
const MESSAGE = "CLAUDE.md must be a symbolic link to AGENTS.md";

/**
 * Reports every CLAUDE.md that is not a symbolic link to AGENTS.md beside it.
 * @internal
 */
export const checkClaudeLinks = Effect.fn("checkClaudeLinks")(function* checkClaudeLinks(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const [listed, links] = yield* Effect.all([files.listedFiles(root), files.linkedFiles(root)], {
    concurrency: "unbounded",
  });
  const problemOf = Effect.fn("problemOf")(function* problemOf(name: string) {
    const file = files.join(root, name);
    const target = yield* files.readLink(file);
    const isLink = pipe(links, Arr.contains(name));
    const pointsElsewhere = pipe(
      target,
      Option.exists((value) => value !== AGENTS),
    );
    return pipe(
      Option.liftPredicate(file, () => !isLink || pointsElsewhere),
      Option.map((path): Problem => ({
        file: path,
        line: FIRST,
        column: FIRST,
        rule: RULE,
        message: MESSAGE,
      })),
    );
  });
  const claude = pipe(
    listed,
    Arr.filter((name) => files.basename(name) === CLAUDE),
  );
  const found = yield* Effect.forEach(claude, problemOf, { concurrency: READ_CONCURRENCY });
  return Arr.getSomes(found);
});
