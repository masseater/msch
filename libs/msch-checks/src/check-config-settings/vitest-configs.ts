import { SCRIPT_EXTENSIONS, VITE_CONFIG_FILE } from "@r_masseater/glossary";
import { exempt } from "@r_masseater/msch-vocabulary";
import { baseName } from "@r_masseater/quinvaro";
import { matcher } from "@r_masseater/quinvaro/glob";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, pipe } from "effect";

/** @hime5 msch.vitest-configs.names */
const VITEST_CONFIGS: readonly string[] = pipe(
  SCRIPT_EXTENSIONS,
  Arr.map((extension) => `vitest.config${extension}`),
);

const problemAt = problemInFile("vitest-config");

/** @internal */
export const vitestConfigProblems = Effect.fn(function* vitestConfigProblems(root: string) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const isExempt = matcher(exempt);
  return pipe(
    listed,
    Arr.filter((name) => Arr.contains(VITEST_CONFIGS, baseName(name)) && !isExempt(name)),
    Arr.map((name) =>
      problemAt(
        files.join(root, name),
        `keeps the settings of Vitest apart from ${VITE_CONFIG_FILE}. Vitest reads only one of the two files, so the settings of the other stop applying without a word, and msch reads only ${VITE_CONFIG_FILE}. Move them to the test key of the ${VITE_CONFIG_FILE} next to it, several projects to test.projects, and delete this file.`,
      ),
    ),
  );
});
