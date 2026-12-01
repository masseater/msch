import { globSync, readFileSync } from "node:fs";
import path from "node:path";

import { Array as Arr, Option, Order, Predicate, pipe } from "effect";

import { splitFrontmatter } from "#/shared/lib/frontmatter.ts";
import type { Frontmatter } from "#/shared/lib/frontmatter.ts";
import { isIndexSkill } from "#/shared/lib/index-skill.ts";

const SKILL_FILES = [
  ".agents/skills/*/SKILL.md",
  ".claude/skills/*/SKILL.md",
  "skills/*/SKILL.md",
  "plugins/*/skills/*/SKILL.md",
];

const nameOf = ({ fields }: Frontmatter): Option.Option<string> =>
  Option.filter(Option.fromNullishOr(fields["name"]), Predicate.isString);

const readSource = Option.liftThrowable((file: string): string => readFileSync(file, "utf8"));

const indexNameAt =
  (root: string) =>
  (file: string): Option.Option<string> =>
    pipe(
      readSource(path.join(root, file)),
      Option.flatMap(splitFrontmatter),
      Option.filter(isIndexSkill),
      Option.flatMap(nameOf),
    );

export const indexSkillIn = (root: string): Option.Option<string> =>
  pipe(
    globSync(SKILL_FILES, { cwd: root }),
    Arr.sortBy(Order.String),
    Arr.findFirst(indexNameAt(root)),
  );
