import { installedManifest } from "@r_masseater/repo-kit/package-dependencies";
import { Effect, Option, Schema, pipe } from "effect";

import { originOf, slugOf } from "#/repository-origin.ts";

/** @hime5 msch.renovate-preset.repository-field */
const RepositoryField = Schema.Struct({ url: Schema.String, directory: Schema.String });

const decodeRepository = Schema.decodeUnknownOption(RepositoryField);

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
