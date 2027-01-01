import { SCRIPT_EXTENSIONS } from "@r_masseater/glossary";
import { JSX_MODULE_EXTENSIONS } from "@r_masseater/msch-vocabulary";
import { hasExtension } from "@r_masseater/quinvaro";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { scriptOf } from "./literal-strings.ts";

/** @hime5 msch.written-scripts.read-concurrency */
const READ_CONCURRENCY = 16;

const isScript = hasExtension(new Set([...SCRIPT_EXTENSIONS, ...JSX_MODULE_EXTENSIONS]));

/** @hime5 msch.written-scripts.written-script */
interface WrittenScript {
  readonly file: string;
  readonly source: string;
  readonly program: unknown;
}

const writtenScript = Effect.fn(function* writtenScript(
  file: string,
  isWanted: (source: string) => boolean,
) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(file);
  const source = pipe(text, Option.filter(isWanted));
  if (Option.isNone(source)) {
    return Option.none<WrittenScript>();
  }
  const script = yield* scriptOf(file, source.value);
  return pipe(
    script,
    Option.map(({ program }): WrittenScript => ({ file, source: source.value, program })),
  );
});

/** @internal */
export const writtenScripts = Effect.fn(function* writtenScripts(
  root: string,
  isOwned: (file: string) => boolean,
  isWanted: (source: string) => boolean,
) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const scripts = pipe(
    listed,
    Arr.filter((file) => isScript(file) && isOwned(file)),
  );
  const found = yield* Effect.forEach(
    scripts,
    (file) => writtenScript(files.join(root, file), isWanted),
    { concurrency: READ_CONCURRENCY },
  );
  return Arr.getSomes(found);
});
