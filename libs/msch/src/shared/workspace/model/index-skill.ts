import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Order, Predicate, pipe } from "effect";

import { splitFrontmatter } from "#/shared/lib/frontmatter.ts";
import type { Frontmatter } from "#/shared/lib/frontmatter.ts";
import { INDEX_SKILL } from "#/shared/lib/index-skill.ts";

/** @hime5 msch.index-skill.skill-directories Directories outside plugins where skills are kept. */
const SKILL_DIRECTORIES = [".agents/skills", ".claude/skills", "skills"];

/** @hime5 msch.index-skill.plugins Directory that holds the repository's plugins. */
const PLUGINS = "plugins";

/** @hime5 msch.index-skill.skills Directory of a plugin that holds its skills. */
const SKILLS = "skills";

/** @hime5 msch.index-skill.skill-file File that defines a skill inside its directory. */
const SKILL_FILE = "SKILL.md";

/** @hime5 msch.index-skill.read-concurrency How many skill files are read at once. */
const READ_CONCURRENCY = 16;

const nameOf = ({ fields }: Frontmatter): Option.Option<string> =>
  Option.filter(Option.fromNullishOr(fields["name"]), Predicate.isString);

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

export const indexSkillIn = Effect.fn("indexSkillIn")(function* indexSkillIn(root: string) {
  const found = yield* skillFiles(root);
  const names = yield* Effect.forEach(found, (file) => indexNameAt(root, file), {
    concurrency: READ_CONCURRENCY,
  });
  return Arr.head(Arr.getSomes(names));
});
