import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect, Option, pipe } from "effect";

import { readRustFile } from "#/rust-syntax/index.ts";
import { loadLanguage, readTree } from "#/tree-sitter/index.ts";

/** @hime5 msch.rust-file.grammar */
const GRAMMAR = "rust";

/** @internal */
export const rustFileIn = Effect.fn(function* rustFileIn(file: string) {
  const files = yield* RepositoryFiles;
  const language = yield* loadLanguage(GRAMMAR).pipe(Effect.orDie);
  const source = yield* files.readFile(file);
  return pipe(
    source,
    Option.flatMap((text) => readTree({ language, source: text, read: readRustFile })),
  );
});
