import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";

/** @hime5 msch.claude-link.rule Rule name under which CLAUDE.md files that are not links are reported. */
const RULE: RuleName = "claude-md-link";

/** @hime5 msch.claude-link.claude-file File name of Claude Code instructions that must point to AGENTS.md. */
const CLAUDE = "CLAUDE.md";

/** @hime5 msch.claude-link.agents-file File name the CLAUDE.md link must target. */
const AGENTS = "AGENTS.md";

/** @hime5 msch.claude-link.first Line and column reported, since the problem concerns the whole file. */
const FIRST = 1;

/** @hime5 msch.claude-link.read-concurrency How many links are read at once. */
const READ_CONCURRENCY = 16;

/** @hime5 msch.claude-link.message Explanation shown for a CLAUDE.md that is a regular file or links elsewhere. */
const MESSAGE = "CLAUDE.md must be a symbolic link to AGENTS.md";

/** @internal */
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
