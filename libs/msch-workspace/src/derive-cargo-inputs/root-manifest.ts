import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect, Option, Schema } from "effect";
import { getStaticTOMLValue, parseTOML } from "toml-eslint-parser";

import { MANIFEST_FILE } from "./cargo-metadata.ts";

const taggedError = Schema.TaggedError;

class ManifestUnreadable extends taggedError<
  ManifestUnreadable,
  { readonly brand: unique symbol }
>()("ManifestUnreadable", { file: Schema.String }) {}

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

export const readManifest = Effect.fn(function* readManifest(root: string) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, MANIFEST_FILE);
  const text = yield* files.readFile(file);
  const value = yield* Effect.try({
    try: () =>
      text.pipe(
        Option.getOrElse(() => ""),
        parseTOML,
        getStaticTOMLValue,
      ),
    catch: () => ManifestUnreadable.make({ file }),
  });
  return yield* encodeJson(value);
});
