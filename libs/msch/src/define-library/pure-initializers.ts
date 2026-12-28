import type { optionalPeerNames } from "@r_masseater/kestrion";
import { Array as Arr, Effect, Option, Schema, pipe } from "effect";
import { join } from "pathe";
import type { Plugin } from "rolldown";
import type { PackUserConfig } from "vite-plus/pack";

import { isDeclaration } from "./declaration-hooks.ts";
import type { MarkedCode } from "./mark-initializers.ts";

type PackageJson = Parameters<typeof optionalPeerNames>[0];

/** @hime5 msch.pure-initializers.no-output-directory */
const NO_OUTPUT_DIRECTORY = "";

const isFileList = Schema.is(Schema.Array(Schema.String));

const effectfulFiles = (
  directory: string,
  { sideEffects }: PackageJson,
): Option.Option<readonly string[]> => {
  if (sideEffects === false) {
    return Option.some([]);
  }
  return pipe(
    Option.liftPredicate(sideEffects, isFileList),
    Option.map(Arr.map((file) => join(directory, file))),
  );
};

const marked = Effect.fn(function* marked(file: string, code: string) {
  const { markInitializers } = yield* Effect.promise(() => import("./mark-initializers.ts"));
  return yield* markInitializers(file, code);
});

const markerBeside = (effectful: readonly string[]): Plugin => ({
  name: "msch:pure-initializers",
  renderChunk: (
    code,
    { fileName, moduleIds },
    { dir = NO_OUTPUT_DIRECTORY },
  ): Promise<MarkedCode | undefined> => {
    const files = [join(dir, fileName), ...moduleIds];
    const listed = Arr.intersection(files, effectful);
    const free = Arr.isReadonlyArrayEmpty(listed) && !isDeclaration(fileName);
    return marked(fileName, code).pipe(
      Effect.when(Effect.succeed(free)),
      Effect.map(Option.getOrUndefined),
      Effect.runPromise,
    );
  },
});

export const withPureInitializers =
  (directory: string, manifest: PackageJson) =>
  (pack: PackUserConfig): PackUserConfig =>
    pipe(
      effectfulFiles(directory, manifest),
      Option.match({
        onNone: () => pack,
        onSome: (effectful) => ({ ...pack, plugins: [markerBeside(effectful), pack.plugins] }),
      }),
    );
