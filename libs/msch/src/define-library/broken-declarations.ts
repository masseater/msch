import { TSCONFIG_FILE } from "@r_masseater/glossary";
import { typeScriptCompiler } from "@r_masseater/repo-kit/project";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Schema, pipe } from "effect";

import { anyExportsIn } from "./any-exports.ts";

const taggedError = Schema.TaggedError;

/** @internal */
export class BrokenDeclarations extends taggedError<
  BrokenDeclarations,
  { readonly brand: unique symbol }
>()("BrokenDeclarations", { message: Schema.String }) {}

/** @hime5 msch.broken-declarations.advice */
const ADVICE =
  "The built declarations have type errors, which turn into any for the callers of this package. Annotate the export with a type its callers can name, such as ReturnType of a function that is exported.";

/** @hime5 msch.broken-declarations.any-advice */
const ANY_ADVICE =
  "The built declarations export these names as any, so TypeScript checks nothing that a caller does with them. Annotate each export with the type it has, or fix the type that the declaration could not write.";

/** @hime5 msch.broken-declarations.built-declarations */
interface BuiltDeclarations {
  readonly files: readonly string[];
  readonly entries: readonly string[];
}

const refuse = Effect.fn(function* refuse(advice: string, found: readonly string[]) {
  yield* Effect.when(
    BrokenDeclarations.make({ message: Arr.join([advice, ...found], "\n") }),
    Effect.succeed(Arr.isReadonlyArrayNonEmpty(found)),
  );
});

export const brokenDeclarations = Effect.fn(function* brokenDeclarations(
  directory: string,
  built: BuiltDeclarations,
) {
  const files = yield* RepositoryFiles;
  const { api } = yield* typeScriptCompiler;
  const { options } = api.parseConfigFile(files.join(directory, TSCONFIG_FILE));
  const snapshot = api.createSnapshot({
    createPrograms: [
      {
        rootFiles: built.files,
        compilerOptions: { ...options, noEmit: true, skipLibCheck: false },
      },
    ],
  });
  const [program] = snapshot.operation.createdPrograms;
  const shown = (file: string): string => files.relative(directory, file);
  yield* refuse(
    ADVICE,
    pipe(
      program.getSemanticDiagnostics(built.files),
      Arr.map(({ fileName, text }) => `${shown(fileName ?? directory)}: ${text}`),
      Arr.dedupe,
    ),
  );
  const anyExportsOf = pipe(
    Option.fromUndefinedOr(snapshot.getProject(program.id)),
    Option.map(anyExportsIn),
    Option.getOrElse(() => (): readonly string[] => []),
  );
  yield* refuse(
    ANY_ADVICE,
    pipe(
      built.entries,
      Arr.flatMap((file) =>
        pipe(
          anyExportsOf(file),
          Arr.map((name) => `${shown(file)}: ${name}`),
        ),
      ),
    ),
  );
});
