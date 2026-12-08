import { problemAtPosition } from "@r_masseater/repo-kit/problem";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { pluginsIn } from "#/shared/workspace/index.ts";

import { enumerationSignals } from "./enumeration-signals.ts";
import type { Signal } from "./enumeration-signals.ts";

/** @hime5 msch.skill-enumerations.rule Rule that flags documents which list skills by hand instead of relying on the generated list. */
const RULE: RuleName = "skill-enumeration";

/** @hime5 msch.skill-enumerations.first Column at which a whole-line finding is placed. */
const FIRST = 1;

/** @hime5 msch.skill-enumerations.concurrency How many documents are read at once while looking for skill lists. */
const CONCURRENCY = 16;

/** @hime5 msch.skill-enumerations.document-file Recognizes files whose text may list skills: Markdown and TypeScript. */
const DOCUMENT_FILE = /\.(?:md|ts|tsx)$/u;

const position = problemAtPosition(RULE);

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

/** @internal */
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
