import { ORACLES_PRESET } from "@r_masseater/msch-vocabulary";
import { literalSettings } from "@r_masseater/msch-workspace/workspace";
import { Effect, Option, Schema } from "effect";

type WorkspaceSource = Parameters<typeof literalSettings>[0]["source"];

/** @internal */
export const oraclesOf = Effect.fn(function* oraclesOf(source: WorkspaceSource) {
  const settings = yield* literalSettings({
    source,
    path: ORACLES_PRESET,
    decode: Schema.decodeUnknownEffect(Schema.Literal(true)),
  });
  return Option.isSome(settings);
});
