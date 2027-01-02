import { NODE_MODULES_DIRECTORY, SKILL_FILE } from "@r_masseater/glossary";
import { lockedPackages } from "@r_masseater/msch-workspace/locked-packages";
import { literalOf, stringsIn } from "@r_masseater/msch-workspace/workspace";
import type { describeFinding } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, Schema, pipe } from "effect";

import { problemIn } from "./config-file.ts";
import type { ConfigFile } from "./config-file.ts";

type Problem = Parameters<typeof describeFinding>[0];

/** @hime5 msch.packaged-skills.skills-key */
const SKILLS_KEY = "skills";

/** @hime5 msch.packaged-skills.package-stores */
const PACKAGE_STORES: readonly string[] = [
  NODE_MODULES_DIRECTORY,
  `${NODE_MODULES_DIRECTORY}/.pnpm/${NODE_MODULES_DIRECTORY}`,
];

/** @hime5 msch.packaged-skills.look-concurrency */
const LOOK_CONCURRENCY = 32;

/** @hime5 msch.packaged-skills.source */
const Source = Schema.Struct({ skills: Schema.Array(Schema.String) });

const decodeSources = Schema.decodeUnknownOption(Schema.Record(Schema.String, Source));

/** @hime5 msch.packaged-skills.declared-skill */
interface DeclaredSkill {
  readonly skill: string;
  readonly start: number;
}

const skillsOf = (value: unknown): readonly DeclaredSkill[] => {
  const names = pipe(
    literalOf(value),
    Option.flatMap(decodeSources),
    Option.map(Rec.values),
    Option.getOrElse(() => []),
    Arr.flatMap(({ skills }) => skills),
  );
  return pipe(
    stringsIn(value),
    Arr.filter(({ text }) => Arr.contains(names, text)),
    Arr.map(({ text, start }): DeclaredSkill => ({ skill: text, start })),
    Arr.dedupeWith((left, right) => left.skill === right.skill),
  );
};

const shipperOf = Effect.fn(function* shipperOf(
  root: string,
  packages: readonly string[],
  skill: string,
) {
  const files = yield* RepositoryFiles;
  const ships = Effect.fn(function* ships(name: string) {
    const found = yield* pipe(
      PACKAGE_STORES,
      Effect.filter((store) =>
        files.exists(files.join(root, store, name, SKILLS_KEY, skill, SKILL_FILE)),
      ),
    );
    return Arr.isReadonlyArrayNonEmpty(found);
  });
  const shipping = yield* Effect.filter(packages, ships, { concurrency: LOOK_CONCURRENCY });
  return Arr.head(shipping);
});

/** @internal */
export const packagedSkillProblems = Effect.fn(function* packagedSkillProblems(
  root: string,
  config: ConfigFile,
) {
  const declared = pipe(
    config.objects,
    Arr.flatMap(({ settings }) => settings),
    Arr.filter(({ name }) => config.isRoot && name === SKILLS_KEY),
    Arr.flatMap(({ value }) => skillsOf(value)),
  );
  if (Arr.isReadonlyArrayEmpty(declared)) {
    return [];
  }
  const locked = yield* lockedPackages(root);
  const packages = pipe(
    locked,
    Arr.map(([name]) => name),
    Arr.dedupe,
  );
  const problemAt = problemIn("packaged-skill")(config);
  const found = yield* Effect.forEach(
    declared,
    ({ skill, start }) =>
      shipperOf(root, packages, skill).pipe(
        Effect.map(
          Option.map((shipper): Problem =>
            problemAt(
              start,
              `skills installs ${skill} from GitHub, while the installed package ${shipper} ships a skill of that name at the version this repository runs. Two copies drift apart. Remove it from skills, add ${shipper} to the dependencies of the repository when no package.json names it, and set permissions["${shipper}"].skills to true in pnpm-workspace.yaml, so that pnpm links the one in the package.`,
            ),
          ),
        ),
      ),
    { concurrency: 1 },
  );
  return Arr.getSomes(found);
});
