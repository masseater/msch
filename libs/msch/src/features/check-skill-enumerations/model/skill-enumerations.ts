import { problemAtPosition } from "@r_masseater/repo-kit/problem";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { pluginsIn } from "#/shared/workspace/index.ts";

import { enumerationSignals } from "./enumeration-signals.ts";
import type { Signal } from "./enumeration-signals.ts";

/**
 * Rule that flags documents which list skills by hand instead of relying on the generated list.
 * @hime5 msch.skill-enumerations.rule
 */
const RULE: RuleName = "skill-enumeration";

/**
 * Column at which a whole-line finding is placed.
 * @hime5 msch.skill-enumerations.first
 */
const FIRST = 1;

/**
 * How many documents are read at once while looking for skill lists.
 * @hime5 msch.skill-enumerations.concurrency
 */
const CONCURRENCY = 16;

/**
 * Recognizes files whose text may list skills: Markdown and TypeScript.
 * @hime5 msch.skill-enumerations.document-file
 */
const DOCUMENT_FILE = /\.(?:md|ts|tsx)$/u;

/** Places a skill-list finding at a known line and column. */
const position = problemAtPosition(RULE);

/** Reports the hand-written skill lists in one file. */
const problemsIn = Effect.fn("problemsIn")(function* problemsIn(
  root: string,
  name: string,
  entities: readonly string[],
) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, name);
  const text = yield* files.readFile(file);
  return pipe(
    text,
    Option.map((source) => enumerationSignals(entities)(name, source)),
    Option.getOrElse((): readonly Signal[] => []),
    Arr.map(({ line, reason }): Problem => position(file, { line, column: FIRST }, reason)),
  );
});

/**
 * Finds hand-written lists of the repository's skills, which drift from the real set.
 * @internal
 */
export const checkSkillEnumerations = Effect.fn("checkSkillEnumerations")(
  function* checkSkillEnumerations(root: string) {
    const files = yield* RepositoryFiles;
    const plugins = yield* pluginsIn(root);
    const entities = Arr.dedupe(
      pipe(
        plugins,
        Arr.flatMap(({ name, skills }) => [
          name,
          ...pipe(
            skills,
            Arr.map((skill) => skill.name),
          ),
        ]),
      ),
    );
    if (!Arr.isReadonlyArrayNonEmpty(entities)) {
      return [];
    }
    const listed = yield* files.listedFiles(root);
    const documents = pipe(
      listed,
      Arr.filter((name) => DOCUMENT_FILE.test(name)),
    );
    const found = yield* Effect.forEach(documents, (name) => problemsIn(root, name, entities), {
      concurrency: CONCURRENCY,
    });
    return Arr.flatten(found);
  },
);
