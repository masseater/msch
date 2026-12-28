import { SKILL_FILE } from "@r_masseater/glossary";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Order, Predicate, pipe } from "effect";

import { splitFrontmatter } from "#/frontmatter/index.ts";
import { isIndexSkill } from "#/index-skill/index.ts";

type Frontmatter = Option.Option.Value<ReturnType<typeof splitFrontmatter>>;

/** @hime5 msch.index-skill.plugins */
const PLUGINS = "plugins";

/** @hime5 msch.index-skill.skills */
const SKILLS = "skills";

/** @hime5 msch.index-skill.read-concurrency */
const READ_CONCURRENCY = 16;

const nameOf = ({ fields }: Frontmatter): Option.Option<string> =>
  Option.filter(Option.fromNullishOr(fields["name"]), Predicate.isString);

const skillDirectories = Effect.fn(function* skillDirectories(root: string) {
  const files = yield* RepositoryFiles;
  const plugins = yield* files.readDirectory(files.join(root, PLUGINS));
  return pipe(
    plugins,
    Arr.map((plugin) => files.join(PLUGINS, plugin, SKILLS)),
  );
});

const skillFiles = Effect.fn(function* skillFiles(root: string) {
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

const indexNameAt = Effect.fn(function* indexNameAt(root: string, file: string) {
  const files = yield* RepositoryFiles;
  const source = yield* files.readFile(files.join(root, file));
  return pipe(
    source,
    Option.filter(() => isIndexSkill(file)),
    Option.flatMap(splitFrontmatter),
    Option.flatMap(nameOf),
  );
});

export const indexSkillIn = Effect.fn(function* indexSkillIn(root: string) {
  const found = yield* skillFiles(root);
  const names = yield* Effect.forEach(found, (file) => indexNameAt(root, file), {
    concurrency: READ_CONCURRENCY,
  });
  return Arr.head(Arr.getSomes(names));
});
