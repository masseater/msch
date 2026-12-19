import { plainText } from "@r_masseater/node-repo/process";
import type { Option } from "effect";
import { Array as Arr, Effect, Schema, String as Str } from "effect";
import { ChildProcess } from "effect/process";

import { unwrittenIncludes } from "./cargo-config.ts";
import { CargoMetadataSchema } from "./cargo-metadata.ts";

/** @hime5 msch.read-metadata.success */
const SUCCESS = 0;

/** @hime5 msch.read-metadata.args */
const METADATA_ARGS = ["metadata", "--format-version", "1", "--offline", "--locked"];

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
  const handle = yield* ChildProcess.make("cargo", METADATA_ARGS, {
    cwd: root,
    extendEnv: true,
    stdin: "ignore",
  });
  const [output, problem] = yield* Effect.all(
    [plainText(handle.stdout), plainText(handle.stderr)],
    { concurrency: "unbounded" },
  );
  const code = yield* handle.exitCode;
  if (code !== SUCCESS) {
    const unwritten = yield* unwrittenIncludes(root);
    return yield* MetadataFailed.make({ output: Str.trim(problem), unwritten });
  }
  return yield* decodeMetadata(output);
}, Effect.scoped);
