import { run } from "@r_masseater/node-repo/process";
import type { Option } from "effect";
import { Array as Arr, Effect, Schema } from "effect";

import { unwrittenIncludes } from "./cargo-config.ts";
import { CargoMetadataSchema } from "./cargo-metadata.ts";

/** @hime5 msch.read-metadata.args */
const METADATA_ARGS = ["metadata", "--format-version", "1", "--offline", "--locked"];

/** @hime5 msch.read-metadata.without-install */
const WITHOUT_INSTALL = { RUSTUP_AUTO_INSTALL: "0" };

const decodeMetadata = Schema.decodeUnknownEffect(Schema.fromJsonString(CargoMetadataSchema));

const taggedError = Schema.TaggedError;

class MetadataFailed extends taggedError<MetadataFailed, { readonly brand: unique symbol }>()(
  "MetadataFailed",
  { output: Schema.String, unwritten: Schema.Array(Schema.String) },
) {}

/** @internal */
export const quietWhileUnwritten = ({
  output,
  unwritten,
}: {
  readonly output: string;
  readonly unwritten: readonly string[];
}): Effect.Effect<Option.Option<never>, string> => {
  if (Arr.isReadonlyArrayNonEmpty(unwritten)) {
    return Effect.succeedNone;
  }
  return Effect.fail(output);
};

/** @internal */
export const metadataIn = Effect.fn(function* metadataIn(root: string) {
  const output = yield* run("cargo", METADATA_ARGS, { cwd: root, env: WITHOUT_INSTALL }).pipe(
    Effect.catch(
      Effect.fnUntraced(function* unreadable({ message }) {
        const unwritten = yield* unwrittenIncludes(root);
        return yield* MetadataFailed.make({ output: message, unwritten });
      }),
    ),
  );
  return yield* decodeMetadata(output);
});
