import { installedManifest } from "@r_masseater/repo-kit/package-dependencies";
import { Effect, Option, Schema, pipe } from "effect";

import { originOf, slugOf } from "#/shared/lib/repository-origin.ts";

/** Shape of the repository field of an installed package, read for its URL and directory. */
const RepositoryField = Schema.Struct({ url: Schema.String, directory: Schema.String });

/** Reads the repository field of an installed package. */
const decodeRepository = Schema.decodeUnknownOption(RepositoryField);

/**
 * Finds the Renovate preset an installed package publishes from its GitHub directory, if it is
 * installed.
 */
export const renovatePresetOf = Effect.fn("renovatePresetOf")(function* renovatePresetOf(
  name: string,
  base: string,
) {
  const manifest = yield* installedManifest(name, base);
  return pipe(
    manifest,
    Option.flatMap(({ repository }) => decodeRepository(repository)),
    Option.flatMap(({ url, directory }) =>
      pipe(
        originOf(url),
        Option.map((origin) => `github>${slugOf(origin)}//${directory}/renovate`),
      ),
    ),
  );
});
