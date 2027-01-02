import { createRequire } from "node:module";

import { PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import { readManifest } from "@r_masseater/repo-kit/package-dependencies";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Schema, pipe } from "effect";

type Manifest = Option.Option.Value<Effect.Success<ReturnType<typeof readManifest>>>;

/** @hime5 msch.plover-plugin.package */
const PLOVER = "@r_masseater/plover";

/** @hime5 msch.plover-plugin.read-concurrency */
const READ_CONCURRENCY = 16;

const taggedError = Schema.TaggedError;

class PloverPluginMissing extends taggedError<
  PloverPluginMissing,
  { readonly brand: unique symbol }
>()("PloverPluginMissing", {
  workspace: Schema.String,
  cause: Schema.Unknown,
}) {}

const usesPlover = ({
  dependencies = {},
  devDependencies = {},
  peerDependencies = {},
}: Manifest): boolean => PLOVER in { ...dependencies, ...devDependencies, ...peerDependencies };

const pluginFrom = Effect.fn(function* pluginFrom(root: string, workspace: string) {
  const files = yield* RepositoryFiles;
  const directory = files.join(root, workspace);
  const manifest = yield* readManifest(directory);
  if (!Option.exists(manifest, usesPlover)) {
    return Option.none<string>();
  }
  return yield* Effect.option(
    Effect.try({
      try: () =>
        createRequire(files.join(directory, PACKAGE_JSON_FILE)).resolve(`${PLOVER}/oxlint-plugin`),
      catch: (cause) => PloverPluginMissing.make({ workspace, cause }),
    }),
  );
});

export const ploverPluginIn = (
  root: string,
  directories: readonly string[],
): Effect.Effect<Option.Option<string>, never, RepositoryFiles> =>
  Effect.forEach(directories, (workspace) => pluginFrom(root, workspace), {
    concurrency: READ_CONCURRENCY,
  }).pipe(Effect.map((found) => pipe(Arr.getSomes(found), Arr.head)));
