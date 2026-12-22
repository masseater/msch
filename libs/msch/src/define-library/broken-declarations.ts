import { typeScriptCompiler } from "@r_masseater/repo-kit/project";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Schema, pipe } from "effect";

const taggedError = Schema.TaggedError;

/** @internal */
export class BrokenDeclarations extends taggedError<
  BrokenDeclarations,
  { readonly brand: unique symbol }
>()("BrokenDeclarations", { message: Schema.String }) {}

/** @hime5 msch.broken-declarations.tsconfig */
const TSCONFIG = "tsconfig.json";

/** @hime5 msch.broken-declarations.advice */
const ADVICE =
  "The built declarations have type errors, which turn into any for the callers of this package. Annotate the export with a type its callers can name, such as ReturnType of a function that is exported.";

export const brokenDeclarations = Effect.fn(function* brokenDeclarations(
  directory: string,
  declarations: readonly string[],
) {
  const files = yield* RepositoryFiles;
  const { api } = yield* typeScriptCompiler;
  const { options } = api.parseConfigFile(files.join(directory, TSCONFIG));
  const program = api.createProgram(declarations, {
    ...options,
    noEmit: true,
    skipLibCheck: false,
  });
  const found = pipe(
    program.getSemanticDiagnostics(declarations),
    Arr.map(({ fileName, text }) => `${files.relative(directory, fileName ?? directory)}: ${text}`),
    Arr.dedupe,
  );
  yield* Effect.when(
    BrokenDeclarations.make({ message: Arr.join([ADVICE, ...found], "\n") }),
    Effect.succeed(Arr.isReadonlyArrayNonEmpty(found)),
  );
});
