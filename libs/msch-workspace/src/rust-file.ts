import { TREE_SITTER_GRAMMAR } from "@r_masseater/msch-vocabulary";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect, Option, pipe } from "effect";

import { readRustFile } from "./rust-syntax/index.ts";
import { loadLanguage, readTree } from "./tree-sitter/index.ts";

/** @internal */
export const rustFileIn = Effect.fn(function* rustFileIn(file: string) {
  const files = yield* RepositoryFiles;
  const language = yield* loadLanguage(TREE_SITTER_GRAMMAR.rust).pipe(Effect.orDie);
  const source = yield* files.readFile(file);
  return pipe(
    source,
    Option.flatMap((text) => readTree({ language, source: text, read: readRustFile })),
  );
});
