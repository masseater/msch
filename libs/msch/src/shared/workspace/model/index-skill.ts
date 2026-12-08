import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Order, Predicate, pipe } from "effect";

import { splitFrontmatter } from "#/shared/lib/frontmatter.ts";
import type { Frontmatter } from "#/shared/lib/frontmatter.ts";
import { INDEX_SKILL } from "#/shared/lib/index-skill.ts";

/**
 * Directories outside plugins where skills are kept.
 * @hime5 msch.index-skill.skill-directories
 */
const SKILL_DIRECTORIES = [".agents/skills", ".claude/skills", "skills"];

/**
 * Directory that holds the repository's plugins.
 * @hime5 msch.index-skill.plugins
 */
const PLUGINS = "plugins";

/**
 * Directory of a plugin that holds its skills.
 * @hime5 msch.index-skill.skills
 */
const SKILLS = "skills";

/**
 * File that defines a skill inside its directory.
 * @hime5 msch.index-skill.skill-file
 */
const SKILL_FILE = "SKILL.md";

/**
 * How many skill files are read at once.
 * @hime5 msch.index-skill.read-concurrency
 */
const READ_CONCURRENCY = 16;

/** Reads the name a skill declares in its frontmatter. */
const nameOf = ({ fields }: Frontmatter): Option.Option<string> =>
  Option.filter(Option.fromNullishOr(fields["name"]), Predicate.isString);

/** Lists every directory where the repository keeps skills. */
const skillDirectories = Effect.fn("skillDirectories")(function* skillDirectories(root: string) {
  const files = yield* RepositoryFiles;
  const plugins = yield* files.readDirectory(files.join(root, PLUGINS));
  return [
    ...SKILL_DIRECTORIES,
    ...pipe(
      plugins,
      Arr.map((plugin) => files.join(PLUGINS, plugin, SKILLS)),
    ),
  ];
});

/** Lists the skill files of the repository. */
const skillFiles = Effect.fn("skillFiles")(function* skillFiles(root: string) {
  const files = yield* RepositoryFiles;
  const directories = yield* skillDirectories(root);
  const found = yield* Effect.forEach(
    directories,
    (directory) =>
      files
        .readDirectory(files.join(root, directory))
        .pipe(Effect.map(Arr.map((name) => files.join(directory, name, SKILL_FILE)))),
    { concurrency: READ_CONCURRENCY },
  );
  return pipe(Arr.flatten(found), Arr.sortBy(Order.String));
});

/** Reads the name of a skill file if it is an index skill. */
const indexNameAt = Effect.fn("indexNameAt")(function* indexNameAt(root: string, file: string) {
  const files = yield* RepositoryFiles;
  const source = yield* files.readFile(files.join(root, file));
  return pipe(
    source,
    Option.filter(() => INDEX_SKILL.test(file)),
    Option.flatMap(splitFrontmatter),
    Option.flatMap(nameOf),
  );
});

/** Finds the index skill of the repository, which says which skills to load in each situation. */
export const indexSkillIn = Effect.fn("indexSkillIn")(function* indexSkillIn(root: string) {
  const found = yield* skillFiles(root);
  const names = yield* Effect.forEach(found, (file) => indexNameAt(root, file), {
    concurrency: READ_CONCURRENCY,
  });
  return Arr.head(Arr.getSomes(names));
});
