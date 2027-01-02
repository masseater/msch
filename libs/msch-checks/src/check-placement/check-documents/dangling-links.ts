import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.dangling-links.rule */
const RULE: RuleName = "dangling-link";

/** @hime5 msch.dangling-links.separator */
const SEPARATOR = "/";

/** @hime5 msch.dangling-links.file-start */
const FILE_START = 1;

/** @hime5 msch.dangling-links.read-concurrency */
const READ_CONCURRENCY = 16;

const holds =
  (target: string) =>
  (name: string): boolean =>
    name === target || Str.startsWith(`${target}${SEPARATOR}`)(name);

/** @internal */
export const checkDanglingLinks = Effect.fn(function* checkDanglingLinks(root: string) {
  const files = yield* RepositoryFiles;
  const [links, listed] = yield* Effect.all([files.linkedFiles(root), files.listedFiles(root)], {
    concurrency: "unbounded",
  });
  const problemOf = Effect.fn(function* problemOf(name: string) {
    const file = files.join(root, name);
    const link = yield* files.readLink(file);
    return pipe(
      link,
      Option.map((target) => files.relative(root, files.resolve(files.dirname(file), target))),
      Option.filter((target) => !pipe(listed, Arr.some(holds(target)))),
      Option.map((target): Problem => ({
        file,
        line: FILE_START,
        column: FILE_START,
        rule: RULE,
        message: `is a link to ${target}, where no file is tracked. A fresh checkout gets a link to nothing, and GitHub Actions fails to load the repository's actions. Track a file there, such as .gitkeep, or delete the link.`,
      })),
    );
  });
  const found = yield* Effect.forEach(links, problemOf, { concurrency: READ_CONCURRENCY });
  return Arr.getSomes(found);
});
