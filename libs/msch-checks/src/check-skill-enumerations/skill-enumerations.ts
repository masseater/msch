import { MARKDOWN_EXTENSION, SCRIPT_EXTENSION } from "@r_masseater/glossary";
import { cachedPerFile } from "@r_masseater/msch-workspace/file-results";
import { pluginsIn } from "@r_masseater/msch-workspace/workspace";
import { problemAtPosition, problemsCodec } from "@r_masseater/repo-kit/problem";
import type { describeFinding } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Schema, pipe } from "effect";
import { extname } from "pathe";

import { enumerationSignals } from "./enumeration-signals.ts";
import type { Signal } from "./enumeration-signals.ts";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.skill-enumerations.rule */
const RULE: RuleName = "skill-enumeration";

/** @hime5 msch.skill-enumerations.file-start */
const FILE_START = 1;

/** @hime5 msch.skill-enumerations.entities-json */
const EntitiesJson = Schema.String.pipe(Schema.Array, Schema.fromJsonString);

/** @hime5 msch.skill-enumerations.document-extensions */
const DOCUMENT_EXTENSIONS: ReadonlySet<string> = new Set([
  MARKDOWN_EXTENSION,
  SCRIPT_EXTENSION.ts,
  SCRIPT_EXTENSION.tsx,
]);

const position = problemAtPosition(RULE);

const problemsIn = Effect.fn(function* problemsIn(
  root: string,
  name: string,
  entities: readonly string[],
) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, name);
  const text = yield* files.readFile(file);
  const signals = yield* Option.match(text, {
    onNone: () => Effect.succeed<readonly Signal[]>([]),
    onSome: (source) => enumerationSignals(entities)(name, source),
  });
  return pipe(
    signals,
    Arr.map(({ line, reason }): Problem => position(file, { line, column: FILE_START }, reason)),
  );
});

/** @internal */
export const checkSkillEnumerations = Effect.fn(function* checkSkillEnumerations(root: string) {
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
    Arr.filter((name) => DOCUMENT_EXTENSIONS.has(extname(name))),
    Arr.map((name) => ({ name, file: files.join(root, name) })),
  );
  const salt = yield* Schema.encodeEffect(EntitiesJson)(entities).pipe(Effect.orDie);
  return yield* cachedPerFile({
    root,
    name: "skill-enumerations",
    salt: [salt],
    codec: problemsCodec(),
  })(documents, ({ name }) => problemsIn(root, name, entities));
});
