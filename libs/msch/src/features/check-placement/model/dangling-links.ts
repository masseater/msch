import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

/**
 * Rule id for a symlink pointing at a path where git tracks nothing.
 * @hime5 msch.dangling-links.rule
 */
const RULE: RuleName = "dangling-link";

/**
 * Path separator used to tell whether a tracked file sits under a link target.
 * @hime5 msch.dangling-links.separator
 */
const SEPARATOR = "/";

/**
 * Line and column reported for a dangling link, which has no text to point into.
 * @hime5 msch.dangling-links.first
 */
const FIRST = 1;

/**
 * How many symlinks are read at once.
 * @hime5 msch.dangling-links.read-concurrency
 */
const READ_CONCURRENCY = 16;

/** Tells whether a tracked path is the target itself or lies inside it. */
const holds =
  (target: string) =>
  (name: string): boolean =>
    name === target || Str.startsWith(`${target}${SEPARATOR}`)(name);

/**
 * Reports tracked symlinks whose target is not tracked, since a fresh checkout would get a broken
 * link.
 * @internal
 */
export const checkDanglingLinks = Effect.fn("checkDanglingLinks")(function* checkDanglingLinks(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const [links, listed] = yield* Effect.all([files.linkedFiles(root), files.listedFiles(root)], {
    concurrency: "unbounded",
  });
  const problemOf = Effect.fn("problemOf")(function* problemOf(name: string) {
    const file = files.join(root, name);
    const link = yield* files.readLink(file);
    return pipe(
      link,
      Option.map((target) => files.relative(root, files.resolve(files.dirname(file), target))),
      Option.filter((target) => !pipe(listed, Arr.some(holds(target)))),
      Option.map((target): Problem => ({
        file,
        line: FIRST,
        column: FIRST,
        rule: RULE,
        message: `is a link to ${target}, where no file is tracked. A fresh checkout gets a link to nothing, and GitHub Actions fails to load the repository's actions. Track a file there, such as .gitkeep, or delete the link.`,
      })),
    );
  });
  const found = yield* Effect.forEach(links, problemOf, { concurrency: READ_CONCURRENCY });
  return Arr.getSomes(found);
});
